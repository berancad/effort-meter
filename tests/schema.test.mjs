import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from './helpers/run-cli.mjs';
import { writeFixture } from './helpers/fixture.mjs';

const SCHEMA_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..', 'specs', '001-effort-meter-cli', 'contracts', 'report.schema.json',
);

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function matchesType(v, t) {
  const actual = typeOf(v);
  if (t === 'integer') return actual === 'number' && Number.isInteger(v);
  if (t === 'number') return actual === 'number' && Number.isFinite(v);
  return actual === t;
}

// Минимальный валидатор подмножества JSON Schema draft-07, задействованного в
// report.schema.json ($ref, const, enum, type, required, properties, items,
// additionalProperties, minimum/maximum/exclusiveMinimum, minItems/maxItems).
function validate(value, schema, root, at, errors) {
  if (!schema || typeof schema !== 'object') return;
  if (schema.$ref) {
    let target = root;
    for (const seg of schema.$ref.replace(/^#\//, '').split('/')) target = target[seg];
    return validate(value, target, root, at, errors);
  }
  if ('const' in schema && value !== schema.const) errors.push(`${at}: ожидалось const ${JSON.stringify(schema.const)}, получено ${JSON.stringify(value)}`);
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => Object.is(e, value))) errors.push(`${at}: ${JSON.stringify(value)} не входит в enum`);
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      errors.push(`${at}: тип ${typeOf(value)} не из ${JSON.stringify(types)}`);
      return;
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) errors.push(`${at}: ${value} < minimum ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errors.push(`${at}: ${value} > maximum ${schema.maximum}`);
    if (schema.exclusiveMinimum != null && value <= schema.exclusiveMinimum) errors.push(`${at}: ${value} <= exclusiveMinimum ${schema.exclusiveMinimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) errors.push(`${at}: элементов меньше ${schema.minItems}`);
    if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${at}: элементов больше ${schema.maxItems}`);
    if (Array.isArray(schema.items)) {
      schema.items.forEach((s, i) => { if (i < value.length) validate(value[i], s, root, `${at}[${i}]`, errors); });
    } else if (schema.items) {
      value.forEach((v, i) => validate(v, schema.items, root, `${at}[${i}]`, errors));
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) if (!(req in value)) errors.push(`${at}: отсутствует обязательное "${req}"`);
    }
    if (schema.properties) {
      for (const [k, v] of Object.entries(value)) {
        if (schema.properties[k]) validate(v, schema.properties[k], root, `${at}.${k}`, errors);
        else if (schema.additionalProperties === false) errors.push(`${at}: лишнее свойство "${k}"`);
      }
    }
  }
}

// Фикстура с N моделями и растущими медианами действий; CLI вызывается на её базе.
function cliJson(t, n) {
  const counts = [1, 3, 6, 10, 15, 21];
  const sessions = [];
  const messages = [];
  const parts = [];
  for (let i = 0; i < n; i++) {
    const id = `s${i}`;
    const mid = `m${i}`;
    sessions.push({ id, timeCreated: 2_000 + i * 1_000 });
    messages.push({ id: mid, sessionId: id, modelId: `model-${String.fromCharCode(97 + i)}` });
    for (let j = 0; j < counts[i]; j++) parts.push({ messageId: mid, sessionId: id, name: 'read' });
  }
  const fx = writeFixture({ sessions, messages, parts });
  t.after(() => fx.cleanup());

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-schema-'));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  const out = path.join(outDir, 'report.json');
  const r = runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--format', 'json', '--out', out]);
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

function validateAgainstSchema(json) {
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const errors = [];
  validate(json, schema, schema, '$', errors);
  return errors;
}

test('004/FR-010: JSON-отчёт соответствует report.schema.json (≥4 моделей)', (t) => {
  const json = cliJson(t, 4);
  const errors = validateAgainstSchema(json);
  assert.deepEqual(errors, [], errors.join('\n'));
  assert.equal(json.effort.referenceK, 42);
  assert.ok(json.modelsByEffort.every((m) => m.effortBand && Number.isInteger(m.effortPercentile)));
});

test('004/FR-005: JSON-отчёт соответствует схеме при <4 моделях (effortBand = null)', (t) => {
  const json = cliJson(t, 3);
  const errors = validateAgainstSchema(json);
  assert.deepEqual(errors, [], errors.join('\n'));
  assert.ok(json.modelsByEffort.every((m) => m.effortBand === null && Number.isInteger(m.effortPercentile)));
});

test('005: JSON отчёта по всем проектам соответствует схеме (--scope all)', (t) => {
  const now = Date.now();
  const fx = writeFixture({
    projects: [
      { id: 'pa', worktree: '/tmp/schema-a', name: 'schema-a' },
      { id: 'pb', worktree: '/tmp/schema-b', name: 'schema-b' },
    ],
    sessions: [
      { id: 's1', projectId: 'pa', directory: '/tmp/schema-a', timeCreated: now - 2_000 },
      { id: 's2', projectId: 'pb', directory: '/tmp/schema-b', timeCreated: now - 1_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's2', modelId: 'model-b' },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'read' },
      { messageId: 'm2', sessionId: 's2', name: 'read' },
    ],
  });
  t.after(() => fx.cleanup());

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-schema-all-'));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  const out = path.join(outDir, 'report.json');
  const r = runCli(['--db', fx.dbPath, '--scope', 'all', '--format', 'json', '--out', out]);
  assert.equal(r.code, 0, r.stderr);

  const json = JSON.parse(fs.readFileSync(out, 'utf8'));
  const errors = validateAgainstSchema(json);
  assert.deepEqual(errors, [], errors.join('\n'));
  assert.equal(json.project.all, true);
  assert.equal(json.project.scope, 'all');
  assert.equal(json.project.worktree, null);
  assert.equal(json.window.scope, 'all');
  assert.equal(json.models.length, 2);
});

// 013: схема расширена полями toolTokens и cost (по области и у модели).
test('013/FR-001/FR-006: JSON несёт toolTokens и cost и соответствует схеме', (t) => {
  const json = cliJson(t, 4);
  const errors = validateAgainstSchema(json);
  assert.deepEqual(errors, [], errors.join('\n'));

  assert.ok(Array.isArray(json.toolTokens));
  assert.equal(typeof json.cost.total, 'number');
  assert.ok(Array.isArray(json.cost.byTool));
  for (const m of json.models) {
    assert.ok(Array.isArray(m.toolTokens), 'у модели есть toolTokens');
    assert.equal(typeof m.cost, 'number', 'у модели есть cost');
  }
});
