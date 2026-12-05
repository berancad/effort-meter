import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFixture } from './helpers/fixture.mjs';
import { initRepo, fakeOpencode, writeTask, tempDir } from './helpers/controlled-env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMMAND_FILE = path.join(ROOT, '.opencode', 'commands', 'effort-bench.md');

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

test('структура: frontmatter, shell-блок с run, --stdout и $ARGUMENTS', () => {
  const text = readCommand();
  assert.match(frontmatter(text), /^description:\s*\S/m, 'нужен frontmatter description');

  const block = shellBlock(text);
  assert.match(block, /\.\/effort-meter\.mjs/, 'команда вызывает ядро effort-meter.mjs');
  assert.match(block, /\brun\b/, 'команда запускает режим run');
  assert.match(block, /--stdout/, 'сводка ядра идёт в stdout');
  assert.match(block, /\$ARGUMENTS\s*$/, '$ARGUMENTS пробрасывается и стоит в конце');
});

test('инструкция ведёт к контролируемому отчёту и покрывает ошибки', () => {
  const text = readCommand();
  assert.match(text, /--basis controlled/, 'подсказан контролируемый отчёт');
  assert.match(text, /reports\/controlled/, 'указан путь к манифесту');
  assert.match(text, /код возврата `2`|код 2/, 'инструкция про код возврата 2');
  assert.match(text, /stderr/, 'инструкция про диагностику в stderr');
  assert.match(text, /--help/, 'подсказка про --help');
});

test('run: команда прогоняет задачу по моделям и пишет манифест', (t) => {
  const fx = writeFixture({ sessions: [], messages: [], parts: [] });
  t.after(() => fx.cleanup());
  const { repo } = initRepo(t);
  const task = writeTask(t);
  const opencode = fakeOpencode(t);
  const controlsDir = tempDir(t, 'effort-controls-');

  const r = runCommandBlock(
    `--task ${task} --models prov/a,prov/b --db ${fx.dbPath} --repo ${repo} ` +
      `--opencode ${opencode} --controls-dir ${controlsDir} --stdout`,
  );
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /манифест:/);

  const manifest = JSON.parse(fs.readFileSync(path.join(controlsDir, 'demo-task.json'), 'utf8'));
  assert.equal(manifest.runs.length, 2);
  assert.deepEqual(manifest.runs.map((x) => x.model).sort(), ['prov/a', 'prov/b']);
});

test('run: отсутствующая задача даёт код 2 и диагностику ядра', () => {
  const r = runCommandBlock('--task /nope/task.md --models prov/a');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /ошибка:/);
});
