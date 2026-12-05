// tests/helpers/controlled-env.mjs
// Общая обвязка для тестов контролируемых прогонов: временный git-репозиторий,
// файл задачи и исполняемая заглушка OpenCode (обёртка над fake-opencode.mjs).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FAKE_OPENCODE = path.join(HERE, 'fake-opencode.mjs');

export function tempDir(t, prefix = 'effort-ctrl-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

// Временный git-репозиторий с одним коммитом; возвращает каталог и SHA коммита.
export function initRepo(t) {
  const repo = tempDir(t, 'effort-repo-');
  git(repo, ['init', '-q']);
  git(repo, ['config', 'user.email', 'test@example.com']);
  git(repo, ['config', 'user.name', 'Test']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(repo, 'README.md'), '# task repo\n');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'init']);
  const commit = git(repo, ['rev-parse', 'HEAD']);
  return { repo, commit };
}

// Исполняемая обёртка, повторяющая контракт `opencode` для харнесса.
export function fakeOpencode(t) {
  const dir = tempDir(t, 'effort-fake-');
  const bin = path.join(dir, 'opencode');
  fs.writeFileSync(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_OPENCODE)} "$@"\n`);
  fs.chmodSync(bin, 0o755);
  return bin;
}

// Файл задачи с frontmatter.
export function writeTask(t, { name = 'demo-task', body = 'Сделай маленькое дело и добавь тест.', ref = 'HEAD', models = null, concurrency = null } = {}) {
  const dir = tempDir(t, 'effort-task-');
  const file = path.join(dir, `${name}.md`);
  const fm = [`name: ${name}`, `ref: ${ref}`];
  if (models) fm.push(`models: ${models}`);
  if (concurrency != null) fm.push(`concurrency: ${concurrency}`);
  fs.writeFileSync(file, `---\n${fm.join('\n')}\n---\n${body}\n`);
  return file;
}
