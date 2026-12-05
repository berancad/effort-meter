import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFixture } from './helpers/fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMMAND_FILE = path.join(ROOT, '.opencode', 'commands', 'effort.md');

function readCommand() {
  return fs.readFileSync(COMMAND_FILE, 'utf8');
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  return m ? m[1] : '';
}

// Первый shell-блок OpenCode в теле команды: !`...`
function shellBlock(text) {
  const m = text.match(/!`([^`]+)`/);
  return m ? m[1].trim() : '';
}

function tempDir(t, prefix = 'effort-command-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fixture(t, name = 'effort-project', worktree = `/tmp/${name}`) {
  const fx = writeFixture({
    project: { id: `p-${name}`, worktree, name },
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', timeCreated: 3_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a', tokens: { input: 10, output: 5 } },
      { id: 'm2', sessionId: 's2', modelId: 'model-b', tokens: { input: 20, output: 8 } },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'read' },
      { messageId: 'm2', sessionId: 's2', name: 'edit' },
    ],
  });
  t.after(() => fx.cleanup());
  return fx;
}

// Запускает ровно тот shell-блок, что стоит в команде, подставив аргументы.
function runCommandBlock(args, { cwd = ROOT } = {}) {
  const block = shellBlock(readCommand());
  const cmd = block.replace('$ARGUMENTS', args);
  const res = spawnSync('sh', ['-c', cmd], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  if (res.error) throw res.error;
  return { code: res.status, stdout: res.stdout, stderr: res.stderr, cmd };
}

test('структура: frontmatter, shell-блок с ядром, --stdout и $ARGUMENTS', () => {
  const text = readCommand();
  assert.match(frontmatter(text), /^description:\s*\S/m, 'нужен frontmatter description');

  const block = shellBlock(text);
  assert.match(block, /\.\/effort-meter\.mjs/, 'команда вызывает ядро effort-meter.mjs');
  assert.match(block, /--stdout/, 'вывод ядра идёт в stdout');
  assert.match(block, /\$ARGUMENTS\s*$/, '$ARGUMENTS пробрасывается и стоит в конце');
});

test('US1: команда без аргументов даёт отчёт с Effort Index и failed %', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const r = runCommandBlock(
    `--db ${fx.dbPath} --project ${fx.projectPath} --out ${path.join(dir, 'r.md')}`,
  );
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /# Effort Meter/);
  assert.match(r.stdout, /Effort Index/);
  assert.match(r.stdout, /ошибки %/);
});

test('US1: команда не меняет источник', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const before = fx.digest();
  const r = runCommandBlock(
    `--db ${fx.dbPath} --project ${fx.projectPath} --out ${path.join(dir, 'r.md')}`,
  );
  assert.equal(r.code, 0, r.stderr);
  assert.equal(fx.digest(), before, 'digest источника до и после совпадает');
});

test('US2: аргументы доходят до ядра (--project и --format json)', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const out = path.join(dir, 'r.json');
  const r = runCommandBlock(
    `--db ${fx.dbPath} --project ${fx.projectPath} --format json --out ${out}`,
  );
  assert.equal(r.code, 0, r.stderr);
  const data = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.ok(Array.isArray(data.models));
  assert.ok(data.models.length >= 2, 'обе модели из фикстуры попали в отчёт');
});

test('US2: аргумент с пробелом доходит как один', (t) => {
  const worktree = tempDir(t, 'effort my project-');
  const fx = fixture(t, 'space-project', worktree);
  const dir = tempDir(t);
  const out = path.join(dir, 'r.json');
  const r = runCommandBlock(
    `--db ${fx.dbPath} --project "${fx.projectPath}" --format json --out ${out}`,
  );
  assert.equal(r.code, 0, r.stderr);
  const data = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(data.project.worktree, fx.projectPath);
  assert.ok(data.models.length >= 2);
});

test('US3: битый флаг даёт код 2 и диагностику ядра', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const r = runCommandBlock(
    `--db ${fx.dbPath} --project ${fx.projectPath} --format pdf --out ${path.join(dir, 'r.md')}`,
  );
  assert.equal(r.code, 2);
  assert.match(r.stderr, /ошибка:/);
});

test('US3: инструкция команды покрывает ошибки ядра', () => {
  const text = readCommand();
  assert.match(text, /код возврата `2`|код 2/, 'инструкция про код возврата 2');
  assert.match(text, /stderr/, 'инструкция про диагностику в stderr');
  assert.match(text, /--help/, 'подсказка про --help');
});
