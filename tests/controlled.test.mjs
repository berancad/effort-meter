import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runCli } from './helpers/run-cli.mjs';
import { writeFixture } from './helpers/fixture.mjs';
import { initRepo, fakeOpencode, writeTask, tempDir } from './helpers/controlled-env.mjs';

function setup(t, opts = {}) {
  const fx = writeFixture({ sessions: [], messages: [], parts: [] });
  t.after(() => fx.cleanup());
  const { repo, commit } = initRepo(t);
  const task = writeTask(t, opts);
  const opencode = fakeOpencode(t);
  const controlsDir = tempDir(t, 'effort-controls-');
  return { fx, repo, commit, task, opencode, controlsDir };
}

function runHarness(s, args = []) {
  return runCli([
    'run', '--task', s.task, '--db', s.fx.dbPath, '--repo', s.repo,
    '--opencode', s.opencode, '--controls-dir', s.controlsDir, ...args,
  ]);
}

function manifest(s, name = 'demo-task') {
  return JSON.parse(fs.readFileSync(path.join(s.controlsDir, `${name}.json`), 'utf8'));
}

test('US1: run создаёт манифест с прогонами, моделями и сессиями', (t) => {
  const s = setup(t);
  const r = runHarness(s, ['--models', 'prov/a,prov/b', '--stdout']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /манифест:/);

  const m = manifest(s);
  assert.equal(m.version, 1);
  assert.equal(m.task.name, 'demo-task');
  assert.equal(m.task.sha256.length, 64);
  assert.equal(m.task.ref, 'HEAD');
  assert.equal(m.runs.length, 2);
  assert.deepEqual(m.runs.map((x) => x.model).sort(), ['prov/a', 'prov/b']);
  for (const run of m.runs) {
    assert.equal(run.status, 'ok', run.error || '');
    assert.equal(run.exitCode, 0);
    assert.ok(run.sessionIds.length >= 1, 'у прогона есть сессия');
  }
  const wtRoot = path.join(s.controlsDir, 'worktrees', 'demo-task');
  assert.ok(!fs.existsSync(wtRoot) || fs.readdirSync(wtRoot).length === 0, 'worktree удалён по умолчанию');
});

test('US1: модели из frontmatter используются без --models', (t) => {
  const s = setup(t, { models: 'prov/x,prov/y' });
  assert.equal(runHarness(s).code, 0);
  assert.deepEqual(manifest(s).runs.map((x) => x.model).sort(), ['prov/x', 'prov/y']);
});

test('US2: все прогоны стартуют с одного коммита', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a,prov/b', '--keep-workspaces']).code, 0);
  const wtRoot = path.join(s.controlsDir, 'worktrees', 'demo-task');
  const dirs = fs.readdirSync(wtRoot);
  assert.equal(dirs.length, 2);
  for (const d of dirs) {
    const head = spawnSync('git', ['-C', path.join(wtRoot, d), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
    assert.equal(head, s.commit, 'прогон стартует с зафиксированного коммита');
  }
});

test('US2: недоступный ref даёт код 2 до запуска моделей', (t) => {
  const s = setup(t);
  const r = runHarness(s, ['--models', 'prov/a', '--ref', 'no-such-ref']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /ref/i);
  assert.ok(!fs.existsSync(path.join(s.controlsDir, 'demo-task.json')));
});

test('US2: отсутствующий файл задачи даёт код 2', (t) => {
  const s = setup(t);
  const r = runCli([
    'run', '--task', '/nope/task.md', '--models', 'prov/a', '--db', s.fx.dbPath,
    '--repo', s.repo, '--opencode', s.opencode, '--controls-dir', s.controlsDir,
  ]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /задач/i);
});

test('US2: смена текста задачи не смешивает версии', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);
  const first = manifest(s);

  fs.writeFileSync(s.task, fs.readFileSync(s.task, 'utf8').replace('маленькое', 'большое'));
  const r = runHarness(s, ['--models', 'prov/a']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /sha256|изменил/i);

  const after = manifest(s);
  assert.equal(after.task.sha256, first.task.sha256, 'старый манифест не перезаписан');
  assert.equal(after.runs.length, 1);
});

test('US3: провал прогона фиксируется, манифест сохраняется', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_EXIT = '3';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_EXIT; });

  const r = runHarness(s, ['--models', 'prov/bad', '--stdout']);
  assert.equal(r.code, 0, r.stderr);
  const run = manifest(s).runs[0];
  assert.equal(run.status, 'failed');
  assert.equal(run.exitCode, 3);
  assert.match(run.error, /3/);
});

test('US3: прогон без сессий помечается incomplete', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_NO_SESSION = '1';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_NO_SESSION; });

  assert.equal(runHarness(s, ['--models', 'prov/empty']).code, 0);
  const run = manifest(s).runs[0];
  assert.equal(run.status, 'incomplete');
  assert.equal(run.sessionIds.length, 0);
});

test('US3: повторный прогон дописывает запись, не перезаписывая старую', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);
  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);
  const m = manifest(s);
  assert.equal(m.runs.length, 2);
  assert.ok(m.runs.every((run) => run.model === 'prov/a'));
});

test('US3: --keep-workspaces сохраняет рабочие пространства', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a', '--keep-workspaces']).code, 0);
  const wtRoot = path.join(s.controlsDir, 'worktrees', 'demo-task');
  assert.ok(fs.existsSync(wtRoot));
  assert.equal(fs.readdirSync(wtRoot).length, 1);
});
