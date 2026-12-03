import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, openReadOnly, resolveProject, quantile, effortIndex, renderMarkdown, renderHtml } from '../effort-meter.mjs';
import { writeFixture } from './helpers/fixture.mjs';
import { defaultOpts } from './helpers/run-cli.mjs';

function build(fx, overrides = {}) {
  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, fx.projectPath);
    return aggregate(db, project, defaultOpts({ project: fx.projectPath, db: fx.dbPath, ...overrides }));
  } finally {
    db.close();
  }
}

test('US1: задача склеивает родителя и субагента', (t) => {
  const fx = writeFixture({
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', parentId: 's1', timeCreated: 3_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1' },
      { id: 'm2', sessionId: 's2' },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'shell' },
      { messageId: 'm2', sessionId: 's2', name: 'read' },
      {
        messageId: 'm2',
        sessionId: 's2',
        name: 'execute',
        metadata: { toolCalls: [{ tool: 'read', status: 'completed' }, { tool: 'grep', status: 'error' }] },
      },
    ],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.totals.sessions, 2);
  assert.equal(r.totals.parents, 1);
  assert.equal(r.totals.subagents, 1);
  assert.equal(r.totals.steps, 2);
  assert.equal(r.totals.toolCalls, 4, 'shell + read + два вложенных execute');
  assert.equal(r.totals.failed, 1);
  assert.equal(r.models.length, 1);
  const m = r.models[0];
  assert.equal(m.taskCount, 1);
  assert.deepEqual(m.taskActions, [6], 'действия = 4 вызова + 2 шага');
  assert.equal(m.medActions, 6);
  assert.equal(m.effortIndex, effortIndex(6, 40));
});

test('US1: execute без вложенных считается обычным вызовом', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1' }],
    parts: [{ messageId: 'm1', sessionId: 's1', name: 'execute' }],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.models[0].tools.total, 1);
  assert.deepEqual(r.models[0].tools.names, [['execute', 1]]);
});

test('US1: задача атрибутируется модели с наибольшим числом шагов', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's1', modelId: 'model-a' },
      { id: 'm3', sessionId: 's1', modelId: 'model-b' },
    ],
    parts: [],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  const a = r.models.find((m) => m.key === 'prov/model-a');
  const b = r.models.find((m) => m.key === 'prov/model-b');
  assert.equal(a.taskCount, 1);
  assert.equal(b.taskCount, 0, 'модель без собственных задач не получает чужую');
  assert.equal(r.modelsByEffort[0].key, 'prov/model-a');
});

test('US1: ошибки и незавершённые вызовы считаются по статусам', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1' }],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'shell', status: 'error' },
      { messageId: 'm1', sessionId: 's1', name: 'read', status: 'running' },
      { messageId: 'm1', sessionId: 's1', name: 'glob', status: 'completed' },
    ],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.models[0].tools.total, 3);
  assert.equal(r.models[0].tools.failed, 1);
  assert.equal(r.models[0].tools.unfinished, 1);
});

test('US1: квантили и Effort Index считаются по формуле', () => {
  assert.equal(quantile([20, 40, 60, 100], 0.9), 88);
  assert.equal(quantile([], 0.5), 0);
  assert.equal(quantile([5], 0.9), 5);
  assert.equal(effortIndex(40, 40), 50);
  assert.equal(effortIndex(0, 40), 0);
  assert.equal(effortIndex(100, 40), 71);
});

test('US2/FR-014: неполные поля дают 0/н/д и пометку о частичных данных', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1', modelId: null, noTokens: true }],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.source.partial, true);
  assert.equal(r.models[0].key, 'unknown/unknown');
  assert.deepEqual(r.models[0].tokens, { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 });
  assert.match(renderMarkdown(r), /частичных данных/);
  assert.match(renderHtml(r), /частичных данных/);
});

test('US1: меньше трёх задач помечается как ориентировочное', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1' }],
    parts: [],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.models[0].taskCount, 1);
  assert.match(renderMarkdown(r), /\*/);
  assert.match(renderHtml(r), /меньше 3 задач/);
});

test('US2: чтение не меняет файл источника и запрещает запись', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1' }],
  });
  t.after(() => fx.cleanup());

  const before = fx.digest();
  build(fx);
  assert.equal(fx.digest(), before);

  const db = openReadOnly(fx.dbPath);
  assert.throws(() => db.exec('CREATE TABLE hack (x INTEGER)'));
  db.close();
});

test('US2: период включает границы и отсекает сессии вне окна', (t) => {
  const fx = writeFixture({
    sessions: [
      { id: 's1', timeCreated: 1_000 },
      { id: 's2', timeCreated: 5_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1' },
      { id: 'm2', sessionId: 's2' },
    ],
  });
  t.after(() => fx.cleanup());

  const within = build(fx, { since: 5_000, until: 5_000 });
  assert.equal(within.totals.sessions, 1);
  assert.equal(within.totals.steps, 1);
  assert.equal(within.window.first, 5_000);

  const all = build(fx);
  assert.equal(all.totals.sessions, 2);
});

test('US2: пустой проект даёт отчёт без падения', (t) => {
  const fx = writeFixture({ sessions: [], messages: [], parts: [] });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.totals.sessions, 0);
  assert.equal(r.models.length, 0);
  assert.equal(r.effort.tasksInScope, 0);
  assert.match(renderMarkdown(r), /не найдено активности/);
  assert.match(renderHtml(r), /не найдено активности/);
});

test('US2/VI: отсутствие таблицы project и parts не роняет отчёт', (t) => {
  const fx = writeFixture({
    withProjectTable: false,
    withPartsTable: false,
    project: { id: 'p1', worktree: '/tmp/no-project-row', name: 'no-project-row' },
    sessions: [{ id: 's1', directory: '/tmp/no-project-row' }],
    messages: [
      {
        id: 'm1',
        sessionId: 's1',
        content: [{ type: 'tool', name: 'read', state: { status: 'completed' } }],
      },
    ],
  });
  t.after(() => fx.cleanup());

  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, '/tmp/no-project-row');
    assert.equal(project.viaFallback, true);
    assert.deepEqual(project.ids, []);
    const r = aggregate(db, project, defaultOpts({ db: fx.dbPath }));
    assert.equal(r.totals.sessions, 1);
    assert.equal(r.totals.toolCalls, 1, 'старая схема читается из content[]');
  } finally {
    db.close();
  }
});