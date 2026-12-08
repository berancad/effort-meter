import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runCli } from './helpers/run-cli.mjs';
import { writeFixture } from './helpers/fixture.mjs';
import { initRepo, fakeOpencode, writeTask, tempDir } from './helpers/controlled-env.mjs';

function setup(t, opts = {}) {
  const fx = writeFixture({ sessions: [], messages: [], parts: [] });
  t.after(() => fx.cleanup());
  const { repo } = initRepo(t);
  const task = writeTask(t, opts);
  const opencode = fakeOpencode(t);
  const controlsDir = tempDir(t, 'effort-controls-');
  return { fx, repo, task, opencode, controlsDir };
}

function runHarness(s, args = []) {
  return runCli([
    'run', '--task', s.task, '--db', s.fx.dbPath, '--repo', s.repo,
    '--opencode', s.opencode, '--controls-dir', s.controlsDir, ...args,
  ]);
}

function reportCli(s, args = []) {
  return runCli([
    '--db', s.fx.dbPath, '--basis', 'controlled', '--task', 'demo-task',
    '--controls-dir', s.controlsDir, ...args,
  ]);
}

test('US1: контролируемый отчёт сравнивает модели на одной задаче (md)', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a,prov/b']).code, 0);

  const r = reportCli(s, ['--stdout']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Основа сравнения: контролируемая/);
  assert.match(r.stdout, /demo-task/);
  assert.match(r.stdout, /Effort Index/);
  assert.match(r.stdout, /prov\/a/);
  assert.match(r.stdout, /prov\/b/);
  assert.match(r.stdout, /ошибки %/);
});

test('US1: JSON-отчёт несёт базис, задачу и модели с Effort Index', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a,prov/b']).code, 0);
  const out = path.join(tempDir(t), 'c.json');
  const r = reportCli(s, ['--format', 'json', '--out', out]);
  assert.equal(r.code, 0, r.stderr);

  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.basis, 'controlled');
  assert.equal(j.task.name, 'demo-task');
  assert.equal(j.task.sha256.length, 64);
  assert.equal(j.models.length, 2);
  assert.equal(j.runs.length, 2);
  for (const m of j.models) {
    assert.equal(typeof m.effortIndex, 'number');
    assert.ok(m.effortIndex >= 0 && m.effortIndex <= 100);
    assert.ok(m.noData === false);
    assert.ok(m.validRunCount >= 1);
    assert.ok(m.medActions >= 1);
  }
  assert.equal(j.totals.runs, 2);
  assert.equal(j.totals.ok, 2);
});

test('US1: html самодостаточен и содержит базис', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);
  const r = reportCli(s, ['--format', 'html', '--stdout']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /<!doctype html>/i);
  assert.match(r.stdout, /контролируемая/);
  assert.doesNotMatch(r.stdout, /https?:\/\/(?!www\.w3\.org)/);
});

test('US1: контролируемый отчёт детерминирован и не меняет источник', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a,prov/b']).code, 0);
  const dir = tempDir(t);
  const before = s.fx.digest();

  const a = path.join(dir, 'a.json');
  const b = path.join(dir, 'b.json');
  assert.equal(reportCli(s, ['--format', 'json', '--out', a]).code, 0);
  assert.equal(reportCli(s, ['--format', 'json', '--out', b]).code, 0);
  assert.equal(fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8'));
  assert.equal(s.fx.digest(), before, 'источник не изменён');
});

test('US3: модель без валидных прогонов помечена «нет данных»', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/good']).code, 0);
  process.env.EFFORT_METER_FAKE_NO_SESSION = '1';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_NO_SESSION; });
  assert.equal(runHarness(s, ['--models', 'prov/empty']).code, 0);

  const out = path.join(tempDir(t), 'c.json');
  const r = reportCli(s, ['--format', 'json', '--out', out]);
  assert.equal(r.code, 0, r.stderr);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  const empty = j.models.find((m) => m.key === 'prov/empty');
  assert.ok(empty);
  assert.equal(empty.noData, true);
  assert.equal(j.totals.incomplete, 1);

  const md = reportCli(s, ['--stdout']);
  assert.match(md.stdout, /нет данных/);
});

test('US1: действия прогона включают субагентов', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_PLAN = JSON.stringify({
    'prov/a': { steps: 2, tools: ['read'], subagent: { steps: 1, tools: ['grep'] } },
  });
  t.after(() => { delete process.env.EFFORT_METER_FAKE_PLAN; });

  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);
  const out = path.join(tempDir(t), 'c.json');
  assert.equal(reportCli(s, ['--format', 'json', '--out', out]).code, 0);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  const run = j.runs[0];
  assert.ok(run.sessionCount >= 2, 'корневая сессия + субагент');
  // 2 шага + 1 инструмент в родителе, 1 шаг + 1 инструмент в субагенте
  assert.ok(run.actions >= 5, `действия включают субагента: ${run.actions}`);
});

test('US3: шапка считает провалы по статусу прогонов, K подставлен в «Как читать цифры»', (t) => {
  const s = setup(t);
  // prov/a: ok, но 2 инструмента с ошибкой; prov/b: failed (exit 1), сессия при этом есть.
  process.env.EFFORT_METER_FAKE_PLAN = JSON.stringify({
    'prov/a': { steps: 2, tools: ['read', 'write'], failed: 2 },
  });
  t.after(() => { delete process.env.EFFORT_METER_FAKE_PLAN; });
  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);

  process.env.EFFORT_METER_FAKE_EXIT = '1';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_EXIT; });
  assert.equal(runHarness(s, ['--models', 'prov/b']).code, 0);

  const out = path.join(tempDir(t), 'c.json');
  assert.equal(reportCli(s, ['--format', 'json', '--out', out]).code, 0);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.totals.runs, 2);
  assert.equal(j.totals.ok, 1);
  assert.equal(j.totals.failed, 1, 'failed — число провалившихся прогонов, а не ошибок инструментов');
  assert.equal(j.totals.failedCalls, 2, 'failedCalls — суммарные ошибки инструментов');

  const md = reportCli(s, ['--stdout']);
  assert.match(md.stdout, /Прогонов: 2 \(ok: 1, failed: 1, incomplete: 0, cancelled: 0\)/);
  assert.match(md.stdout, /K = 42/);
  assert.doesNotMatch(md.stdout, /\$\{r\./, 'в отчёте нет неразвёрнутых шаблонов');
});

test('US1: без манифеста контролируемый отчёт даёт код 2 с подсказкой', (t) => {
  const s = setup(t);
  const r = reportCli(s);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Манифест не найден|run/i);
});
