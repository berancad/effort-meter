import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runCli, CLI } from './helpers/run-cli.mjs';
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

test('008: --timeout обрывает долгий прогон ошибкой «таймаут Nс»', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_DELAY_MS = '3000';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_DELAY_MS; });

  const r = runHarness(s, ['--models', 'prov/slow', '--timeout', '1', '--stdout']);
  assert.equal(r.code, 0, r.stderr);
  const run = manifest(s).runs[0];
  assert.equal(run.status, 'failed');
  assert.equal(run.error, 'таймаут 1с');
});

// ---------------------------------------------------------------------------
// Фича 007: параллельные прогоны (--concurrency) и отмена SIGINT
// ---------------------------------------------------------------------------

function sortedRuns(m) {
  return [...m.runs].sort((a, b) => a.startedAt - b.startedAt);
}

test('007/US1: --concurrency 2 — интервалы прогонов пересекаются, харнесс быстрее', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_DELAY_MS = '1000';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_DELAY_MS; });

  const t0 = Date.now();
  const r = runHarness(s, ['--models', 'prov/a,prov/b,prov/c', '--concurrency', '2', '--stdout']);
  const wall = Date.now() - t0;
  assert.equal(r.code, 0, r.stderr);

  const m = manifest(s);
  assert.equal(m.runs.length, 3);
  assert.ok(m.runs.every((run) => run.status === 'ok'), 'все прогоны успешны');

  // 3 прогона × 1 с при K=2 — две волны (~2.2 с), а не последовательные ~3.3 с.
  assert.ok(wall < 3200, `стена-время ${wall} мс — прогоны выглядят последовательными`);

  // Второй прогон стартовал раньше завершения первого.
  const runs = sortedRuns(m);
  assert.ok(runs[1].startedAt < runs[0].finishedAt, 'интервалы прогонов не пересекаются');
});

test('007/US1: дефолт — все модели стартуют одновременно; --concurrency 1 — последовательно', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_DELAY_MS = '400';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_DELAY_MS; });

  // Дефолт: параллельность = числу моделей, интервалы пересекаются.
  assert.equal(runHarness(s, ['--models', 'prov/a,prov/b']).code, 0);
  const defaultRuns = sortedRuns(manifest(s));
  assert.ok(defaultRuns[1].startedAt < defaultRuns[0].finishedAt, 'дефолт: прогоны не параллельны');

  // --concurrency 1: каждый стартует после завершения предыдущего (поведение 1.1).
  const s2 = setup(t);
  assert.equal(runHarness(s2, ['--models', 'prov/a,prov/b', '--concurrency', '1']).code, 0);
  const seqRuns = sortedRuns(manifest(s2));
  assert.ok(seqRuns[1].startedAt >= seqRuns[0].finishedAt, '--concurrency 1: прогоны не последовательны');
});

test('007/US1: concurrency из frontmatter; флаг важнее frontmatter', (t) => {
  process.env.EFFORT_METER_FAKE_DELAY_MS = '600';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_DELAY_MS; });

  // Frontmatter concurrency: 2 — прогоны пересекаются без флага.
  const s1 = setup(t, { concurrency: 2 });
  assert.equal(runHarness(s1, ['--models', 'prov/a,prov/b,prov/c']).code, 0);
  const runs1 = sortedRuns(manifest(s1));
  assert.ok(runs1[1].startedAt < runs1[0].finishedAt, 'frontmatter concurrency не сработал');

  // Флаг важнее frontmatter: frontmatter говорит 1, флаг — 2.
  const s2 = setup(t, { concurrency: 1 });
  assert.equal(runHarness(s2, ['--models', 'prov/a,prov/b,prov/c', '--concurrency', '2']).code, 0);
  const runs2 = sortedRuns(manifest(s2));
  assert.ok(runs2[1].startedAt < runs2[0].finishedAt, 'флаг не переопределил frontmatter');
});

test('007/US1: --concurrency больше числа моделей — все прогоны исполняются', (t) => {
  const s = setup(t);
  const r = runHarness(s, ['--models', 'prov/a,prov/b', '--concurrency', '5']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(manifest(s).runs.length, 2);
});

test('007/US2: SIGINT отменяет прогон — код 130, cancelled, новые прогоны не стартуют', async (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_DELAY_MS = '4000';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_DELAY_MS; });

  const child = spawn(process.execPath, [
    CLI, 'run', '--task', s.task, '--db', s.fx.dbPath, '--repo', s.repo,
    '--opencode', s.opencode, '--controls-dir', s.controlsDir,
    '--models', 'prov/a,prov/b', '--concurrency', '1',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  // Ждём старта первого прогона: появление worktree означает, что дочерний
  // процесс уже зарегистрирован и будет убит по отмене.
  const wtRoot = path.join(s.controlsDir, 'worktrees', 'demo-task');
  const deadline = Date.now() + 10000;
  while (!fs.existsSync(wtRoot) || fs.readdirSync(wtRoot).length === 0) {
    if (Date.now() > deadline) throw new Error('первый прогон не стартовал');
    await new Promise((r) => setTimeout(r, 50));
  }

  let stderr = '';
  child.stderr.on('data', (c) => { stderr += c; });
  const killer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* мёртв */ } }, 20000);
  child.kill('SIGINT');
  const code = await new Promise((resolve) => child.on('close', resolve));
  clearTimeout(killer);

  assert.equal(code, 130, `код ${code}; stderr: ${stderr}`);
  const m = manifest(s);
  assert.equal(m.runs.length, 1, 'второй прогон не должен был стартовать');
  assert.equal(m.runs[0].model, 'prov/a');
  assert.equal(m.runs[0].status, 'cancelled');
});

test('007/US3: провал всех параллельных прогонов — код 0, все записи в манифесте', (t) => {
  const s = setup(t);
  process.env.EFFORT_METER_FAKE_EXIT = '3';
  t.after(() => { delete process.env.EFFORT_METER_FAKE_EXIT; });

  const r = runHarness(s, ['--models', 'prov/a,prov/b,prov/c', '--concurrency', '2', '--stdout']);
  assert.equal(r.code, 0, r.stderr);
  const m = manifest(s);
  assert.equal(m.runs.length, 3);
  assert.ok(m.runs.every((run) => run.status === 'failed' && run.exitCode === 3));
});

test('010/US1: смена коммита не смешивает прогоны на разных версиях', (t) => {
  const s = setup(t);
  assert.equal(runHarness(s, ['--models', 'prov/a']).code, 0);
  const first = manifest(s);
  assert.match(first.task.commit, /^[0-9a-f]{40}$/, 'коммит зафиксирован в манифесте');

  // Тот же файл задачи и ref `HEAD`, но репозиторий ушёл на новый коммит.
  const git = spawnSync('git', ['-C', s.repo, 'commit', '--allow-empty', '-q', '-m', 'next'], { encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);

  const r = runHarness(s, ['--models', 'prov/a']);
  assert.equal(r.code, 2, r.stderr);
  assert.match(r.stderr, /ref|коммит/i);

  const after = manifest(s);
  assert.equal(after.runs.length, 1, 'новый прогон не добавлен');
  assert.equal(after.task.commit, first.task.commit, 'манифест не перезаписан');
});

// 011/US1: имя из frontmatter очищается, запись не выходит за каталог прогонов.
test('011/US1: имя задачи из frontmatter не выводит манифест из каталога прогонов', (t) => {
  const s = setup(t);
  // Опасное имя — во frontmatter, безопасное — в имени файла.
  const taskFile = path.join(s.controlsDir, 'safe-task.md');
  fs.writeFileSync(taskFile, '---\nname: ../../evil\nref: HEAD\n---\nСделай маленькое дело и добавь тест.\n');

  const r = runCli([
    'run', '--task', taskFile, '--models', 'prov/a', '--db', s.fx.dbPath,
    '--repo', s.repo, '--opencode', s.opencode, '--controls-dir', s.controlsDir,
  ]);
  assert.equal(r.code, 0, r.stderr);

  const json = fs.readdirSync(s.controlsDir).filter((f) => f.endsWith('.json'));
  assert.deepEqual(json, ['..-..-evil.json'], 'имя очищено slugify и лежит внутри каталога');
  assert.ok(!fs.existsSync(path.join(s.controlsDir, '..', 'evil.json')), 'наружу ничего не пишется');
});

// 011/US2: явный путь OpenCode без файла — ошибка, а не тихая подмена бинаря.
test('011/US2: несуществующий --opencode даёт код 2 и не подменяется бинарём', (t) => {
  const s = setup(t);
  const r = runCli([
    'run', '--task', s.task, '--models', 'prov/a', '--db', s.fx.dbPath,
    '--repo', s.repo, '--opencode', '/nope/opencode-cli', '--controls-dir', s.controlsDir,
  ]);
  assert.equal(r.code, 2, r.stdout);
  assert.match(r.stderr, /opencode/i);
  assert.ok(!fs.existsSync(path.join(s.controlsDir, 'demo-task.json')), 'манифест не создан');
});
