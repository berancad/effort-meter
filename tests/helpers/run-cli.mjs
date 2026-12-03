import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'effort-meter.mjs');

export function runCli(args, { cwd } = {}) {
  const res = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  if (res.error) throw res.error;
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

export function defaultOpts(overrides = {}) {
  return {
    project: process.cwd(),
    db: null,
    since: null,
    until: null,
    out: null,
    format: 'md',
    top: 12,
    spanCap: 10,
    effortK: 40,
    stdout: false,
    help: false,
    ...overrides,
  };
}