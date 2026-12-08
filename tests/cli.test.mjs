import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCli } from './helpers/run-cli.mjs';
import { writeFixture } from './helpers/fixture.mjs';
import { parseArgs, DEFAULT_RUN_TIMEOUT_SEC } from '../effort-meter.mjs';

function today() {
  return new Date().toISOString().slice(0, 10);
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fixture(t, name = 'effort-project') {
  const fx = writeFixture({
    project: { id: `p-${name}`, worktree: `/tmp/${name}`, name },
    sessions: [{ id: 's1', timeCreated: 2_000 }],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a', tokens: { input: 10, output: 5 } },
    ],
    parts: [{ messageId: 'm1', sessionId: 's1', name: 'read' }],
  });
  t.after(() => fx.cleanup());
  return fx;
}

test('--help: код 0, опции с дефолтами и алиасами', () => {
  const r = runCli(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /--top <n>/);
  assert.match(r.stdout, /алиас -p/);
  assert.match(r.stdout, /Коды возврата/);
  assert.doesNotMatch(r.stderr, /ошибка/);
});

test('ошибки ввода дают код 2 и сообщение в stderr', () => {
  for (const args of [
    ['--format', 'pdf'],
    ['--top', 'abc'],
    ['--top', '0'],
    ['--span-cap', '-1'],
    ['--effort-k', '0'],
    ['--unknown'],
    ['--db', '/nope/opencode.db'],
    ['--since', 'не-дата'],
  ]) {
    const r = runCli(args);
    assert.equal(r.code, 2, `аргументы: ${args.join(' ')}`);
    assert.match(r.stderr, /ошибка:/);
  }
});

test('US2: повторный запуск даёт побайтно идентичный отчёт', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);

  for (const format of ['json', 'md', 'html']) {
    const a = path.join(dir, `a.${format}`);
    const b = path.join(dir, `b.${format}`);
    assert.equal(runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--format', format, '--out', a]).code, 0);
    assert.equal(runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--format', format, '--out', b]).code, 0);
    assert.equal(fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8'), `${format} должен быть детерминирован`);
  }
});

test('US3: имя по умолчанию и разделение форматов', (t) => {
  const fx = fixture(t, 'my-project');
  const cwd = tempDir(t);

  const md = runCli(['--db', fx.dbPath, '--project', fx.projectPath], { cwd });
  assert.equal(md.code, 0, md.stderr);
  const mdPath = path.join(cwd, 'reports', `my-project-${today()}.md`);
  assert.ok(fs.existsSync(mdPath));

  const html = runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--format', 'html'], { cwd });
  assert.equal(html.code, 0, html.stderr);
  assert.ok(fs.existsSync(path.join(cwd, 'reports', `my-project-${today()}.html`)));
  assert.ok(fs.existsSync(mdPath), 'Markdown не затёрт HTML-отчётом');
});

test('US3: отчёт другого проекта не перезаписывает чужой', (t) => {
  const one = fixture(t, 'project-one');
  const two = fixture(t, 'project-two');
  const cwd = tempDir(t);

  assert.equal(runCli(['--db', one.dbPath, '--project', one.projectPath], { cwd }).code, 0);
  const first = fs.readFileSync(path.join(cwd, 'reports', `project-one-${today()}.md`), 'utf8');

  assert.equal(runCli(['--db', two.dbPath, '--project', two.projectPath], { cwd }).code, 0);
  assert.equal(fs.readFileSync(path.join(cwd, 'reports', `project-one-${today()}.md`), 'utf8'), first);
  assert.ok(fs.existsSync(path.join(cwd, 'reports', `project-two-${today()}.md`)));
});

test('US3: --stdout печатает отчёт и не отменяет запись файла', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const out = path.join(dir, 'report.md');
  const r = runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--out', out, '--stdout']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /# Effort Meter/);
  assert.ok(fs.existsSync(out));
});

test('US2: пустой проект и пустой период завершаются успешно', (t) => {
  const empty = writeFixture({ sessions: [], messages: [], parts: [] });
  t.after(() => empty.cleanup());
  const dir = tempDir(t);

  const zero = runCli(['--db', empty.dbPath, '--project', empty.projectPath, '--out', path.join(dir, 'zero.md')]);
  assert.equal(zero.code, 0, zero.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'zero.md'), 'utf8'), /не найдено активности/);

  const window = runCli([
    '--db', empty.dbPath, '--project', empty.projectPath,
    '--since', '2000-01-01', '--until', '2000-01-02',
    '--out', path.join(dir, 'window.json'), '--format', 'json',
  ]);
  assert.equal(window.code, 0, window.stderr);
});

test('US2: --since позже --until предупреждает, но не падает', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const r = runCli([
    '--db', fx.dbPath, '--project', fx.projectPath,
    '--since', '2026-01-02', '--until', '2026-01-01',
    '--out', path.join(dir, 'backwards.md'),
  ]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /предупреждение/);
});

test('US2: живой источник не меняется после запуска CLI', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const before = fx.digest();
  assert.equal(runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--out', path.join(dir, 'r.md')]).code, 0);
  assert.equal(fx.digest(), before);
});

test('003: новые режимы и опции валидируются (код 2)', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);

  const bad = [
    ['--basis', 'broken'],
    ['--basis', 'controlled'],                        // нет --task
    ['--basis', 'controlled', '--task', 'нет-манифеста', '--db', fx.dbPath],
    ['run'],                                          // нет --task
    ['run', '--task', '/nope.md', '--models', 'a/b', '--db', fx.dbPath],
    ['--timeout', '0'],
    ['--timeout', 'abc'],
  ];
  for (const args of bad) {
    const r = runCli([...args, '--out', path.join(dir, 'x.md')]);
    assert.equal(r.code, 2, `аргументы: ${args.join(' ')} — stderr: ${r.stderr}`);
    assert.match(r.stderr, /ошибка:/);
  }
});

test('003: --help описывает контролируемые прогоны и режим run', () => {
  const r = runCli(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /--basis <b>/);
  assert.match(r.stdout, /run/);
  assert.match(r.stdout, /--opencode <path>/);
  assert.match(r.stdout, /контролируемая/);
});

test('008: дефолт таймаута прогона — 1 час', () => {
  assert.equal(DEFAULT_RUN_TIMEOUT_SEC, 3600);
  const r = runCli(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /--timeout <сек>.*по умолчанию: 3600/);
});

test('007/US3: --concurrency разбирается как целое', () => {
  assert.equal(parseArgs(['run', '--concurrency', '3']).concurrency, 3);
});

test('007/US3: некорректный --concurrency даёт код 2', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  for (const bad of ['0', '-1', 'abc', '1.5', '']) {
    const r = runCli([
      'run', '--task', 'демо', '--db', fx.dbPath, '--concurrency', bad,
      '--out', path.join(dir, 'x.md'),
    ]);
    assert.equal(r.code, 2, `--concurrency ${JSON.stringify(bad)} — stderr: ${r.stderr}`);
    assert.match(r.stderr, /ошибка:/);
  }
});

test('007/US3: --help описывает --concurrency и его дефолт', () => {
  const r = runCli(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /--concurrency <n>/);
  assert.match(r.stdout, /по числу моделей/);
});

test('004/US1: дефолт K равен 42, --effort-k переопределяет', () => {
  assert.equal(parseArgs([]).effortK, 42);
  assert.equal(parseArgs(['--effort-k', '100']).effortK, 100);
});

test('004/US1: --help называет дефолт K=42', () => {
  const r = runCli(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /по умолчанию: 42/);
});

// --- 005: область всех проектов и периоды ---

function multiFixture(t) {
  const now = Date.now();
  const fx = writeFixture({
    projects: [
      { id: 'pa', worktree: '/tmp/proj-a', name: 'proj-a' },
      { id: 'pb', worktree: '/tmp/proj-b', name: 'proj-b' },
    ],
    sessions: [
      { id: 's1', projectId: 'pa', directory: '/tmp/proj-a', timeCreated: now - 2_000 },
      { id: 's2', projectId: 'pb', directory: '/tmp/proj-b', timeCreated: now - 1_000 },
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
  return fx;
}

test('005/US1: --scope day собирает все проекты и пишет day-<дата>.md', (t) => {
  const fx = multiFixture(t);
  const cwd = tempDir(t);

  const r = runCli(['--db', fx.dbPath, '--scope', 'day'], { cwd });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /область: все проекты \(--scope day\)/);

  const out = path.join(cwd, 'reports', `day-${today()}.md`);
  assert.ok(fs.existsSync(out), 'имя по умолчанию — day-<дата>.md');
  const body = fs.readFileSync(out, 'utf8');
  assert.match(body, /Область: все проекты/);
  assert.match(body, /model-a/);
  assert.match(body, /model-b/);
  assert.match(body, /Период: текущие сутки/);
});

test('005/US2: --scope yesterday и week дают свои имена файлов', (t) => {
  const fx = multiFixture(t);
  const cwd = tempDir(t);

  assert.equal(runCli(['--db', fx.dbPath, '--scope', 'yesterday'], { cwd }).code, 0);
  assert.ok(fs.existsSync(path.join(cwd, 'reports', `yesterday-${today()}.md`)));
  assert.equal(runCli(['--db', fx.dbPath, '--scope', 'week'], { cwd }).code, 0);
  assert.ok(fs.existsSync(path.join(cwd, 'reports', `week-${today()}.md`)));

  const stdout = runCli(['--db', fx.dbPath, '--scope', 'yesterday', '--stdout', '--out', path.join(cwd, 'y.md')]);
  assert.equal(stdout.code, 0, stdout.stderr);
  assert.match(stdout.stdout, /Область: все проекты/);
});

test('005/US3: конфликтующие --scope дают код 2', (t) => {
  const fx = multiFixture(t);
  const dir = tempDir(t);
  const bad = [
    ['--scope', 'month'],
    ['--scope', 'day', '--project', fx.projectPath],
    ['--scope', 'day', '--since', '2026-12-01'],
    ['--scope', 'week', '--until', '2026-12-01'],
    ['--scope', 'day', '--basis', 'controlled'],
  ];
  for (const args of bad) {
    const r = runCli([...args, '--db', fx.dbPath, '--out', path.join(dir, 'x.md')]);
    assert.equal(r.code, 2, `аргументы: ${args.join(' ')} — stderr: ${r.stderr}`);
    assert.match(r.stderr, /ошибка:/);
  }
});

test('005/US3: --scope project по умолчанию сохраняет прежнее поведение', (t) => {
  const fx = fixture(t);
  const dir = tempDir(t);
  const a = path.join(dir, 'a.json');
  const b = path.join(dir, 'b.json');
  assert.equal(runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--format', 'json', '--out', a]).code, 0);
  assert.equal(runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--format', 'json', '--out', b]).code, 0);
  assert.equal(fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8'));

  const body = JSON.parse(fs.readFileSync(a, 'utf8'));
  assert.equal(body.project.all, false);
  assert.equal(body.project.scope, 'project');
  assert.equal(body.window.scope, 'project');
  assert.equal(typeof body.project.worktree, 'string');

  const md = runCli(['--db', fx.dbPath, '--project', fx.projectPath, '--out', path.join(dir, 'p.md'), '--stdout']).stdout;
  assert.doesNotMatch(md, /Область: все проекты/);
  assert.match(md, /- Проект:/);

  assert.equal(parseArgs([]).scope, 'project');
  assert.equal(parseArgs(['--scope', 'week']).scope, 'week');
});

test('005/US3: --help описывает --scope', () => {
  const r = runCli(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /--scope <s>/);
  assert.match(r.stdout, /project \| all \| day \| yesterday \| week/);
  assert.match(r.stdout, /по умолчанию: project/);
});