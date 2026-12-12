import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, openReadOnly, resolveProject, quantile, effortIndex, renderMarkdown, renderHtml, scopeWindow, startOfLocalDay, allProjectsScope } from '../effort-meter.mjs';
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
  assert.equal(m.effortIndex, effortIndex(6, 42));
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

// Фикстура с тремя моделями и разными медианами действий (model-c тяжелее всех).
function threeModelFixture() {
  return writeFixture({
    project: { id: 'p3', worktree: '/tmp/scale-project', name: 'scale-project' },
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', timeCreated: 3_000 },
      { id: 's3', timeCreated: 4_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's2', modelId: 'model-b' },
      { id: 'm3', sessionId: 's3', modelId: 'model-c' },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'read' },
      { messageId: 'm2', sessionId: 's2', name: 'read' },
      { messageId: 'm2', sessionId: 's2', name: 'read' },
      { messageId: 'm2', sessionId: 's2', name: 'read' },
      { messageId: 'm3', sessionId: 's3', name: 'read' },
      { messageId: 'm3', sessionId: 's3', name: 'read' },
      { messageId: 'm3', sessionId: 's3', name: 'read' },
      { messageId: 'm3', sessionId: 's3', name: 'read' },
      { messageId: 'm3', sessionId: 's3', name: 'read' },
      { messageId: 'm3', sessionId: 's3', name: 'read' },
    ],
  });
}

test('004/US1: порядок моделей по усилию не зависит от K', (t) => {
  const fx = threeModelFixture();
  t.after(() => fx.cleanup());

  const order = (k) => build(fx, { effortK: k }).modelsByEffort.map((m) => m.key).join('>');
  assert.equal(order(20), order(40));
  assert.equal(order(40), order(100));
  const short = (k) => build(fx, { effortK: k }).modelsByEffort.map((m) => m.key.split('/').pop()).join('>');
  assert.equal(short(40), 'model-c>model-b>model-a', 'кривая строго монотонна по медиане');
});

test('004/US1: одинаковая медиана даёт одинаковый Effort Index в разных проектах', (t) => {
  const a = threeModelFixture();
  const b = threeModelFixture();
  t.after(() => a.cleanup());
  t.after(() => b.cleanup());

  const idx = (fx) => build(fx).modelsByEffort.map((m) => `${m.key}:${m.effortIndex}`).join(',');
  assert.equal(idx(a), idx(b));
});

// Фикстура с N моделями, у каждой своя сессия и растущее число вызовов.
function scaleFixture(n) {
  const counts = [1, 3, 6, 10, 15, 21];
  const sessions = [];
  const messages = [];
  const parts = [];
  for (let i = 0; i < n; i++) {
    const id = `s${i}`;
    const mid = `m${i}`;
    const model = `model-${String.fromCharCode(97 + i)}`;
    sessions.push({ id, timeCreated: 2_000 + i * 1_000 });
    messages.push({ id: mid, sessionId: id, modelId: model });
    for (let j = 0; j < counts[i]; j++) parts.push({ messageId: mid, sessionId: id, name: 'read' });
  }
  return writeFixture({
    project: { id: 'ps', worktree: '/tmp/scale-project', name: 'scale-project' },
    sessions, messages, parts,
  });
}

test('004/US2: ≥4 моделей с разными медианами покрывают все четыре уровня', (t) => {
  const fx = scaleFixture(4);
  t.after(() => fx.cleanup());

  const r = build(fx);
  const short = (m) => m.key.split('/').pop();
  assert.deepEqual(r.modelsByEffort.map(short), ['model-d', 'model-c', 'model-b', 'model-a']);
  assert.deepEqual(r.modelsByEffort.map((m) => m.effortPercentile), [25, 50, 75, 100]);
  assert.deepEqual(r.modelsByEffort.map((m) => m.effortBand), ['veryheavy', 'heavy', 'moderate', 'light']);
});

test('004/US2: <4 моделей — метки подавлены, перцентиль есть', (t) => {
  const fx = scaleFixture(3);
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.modelsByEffort.length, 3);
  for (const m of r.modelsByEffort) {
    assert.equal(m.effortBand, null);
    assert.ok(Number.isInteger(m.effortPercentile), 'перцентиль должен быть числом');
  }
});

test('004/US2: равные медианы дают равный уровень и перцентиль', (t) => {
  const fx = writeFixture({
    project: { id: 'pt', worktree: '/tmp/tie-project', name: 'tie-project' },
    sessions: [
      { id: 's1', timeCreated: 2_000 }, { id: 's2', timeCreated: 3_000 },
      { id: 's3', timeCreated: 4_000 }, { id: 's4', timeCreated: 5_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's2', modelId: 'model-b' },
      { id: 'm3', sessionId: 's3', modelId: 'model-c' },
      { id: 'm4', sessionId: 's4', modelId: 'model-d' },
    ],
    parts: [
      // model-c — самый тяжёлый (6), model-a и model-b равны (3), model-d — лёгкий (1)
      ...Array.from({ length: 6 }, () => ({ messageId: 'm3', sessionId: 's3', name: 'read' })),
      ...Array.from({ length: 3 }, () => ({ messageId: 'm1', sessionId: 's1', name: 'read' })),
      ...Array.from({ length: 3 }, () => ({ messageId: 'm2', sessionId: 's2', name: 'read' })),
      { messageId: 'm4', sessionId: 's4', name: 'read' },
    ],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  const a = r.modelsByEffort.find((m) => m.key.endsWith('model-a'));
  const b = r.modelsByEffort.find((m) => m.key.endsWith('model-b'));
  assert.equal(a.medActions, b.medActions);
  assert.equal(a.effortPercentile, b.effortPercentile);
  assert.equal(a.effortBand, b.effortBand);
});

test('004/US2: модель с нулевой медианой не роняет ранжирование', async () => {
  const { assignBands } = await import('../effort-meter.mjs');
  const models = [
    { key: 'a', medActions: 5 },
    { key: 'b', medActions: 0 },
    { key: 'c', medActions: 10 },
    { key: 'd', medActions: 2 },
  ];
  assignBands(models);
  for (const m of models) assert.ok(Number.isInteger(m.effortPercentile));
  assert.equal(models.find((m) => m.key === 'b').effortBand, 'light');
});

// 005: границы пресетов period считаются локальным календарём.
test('005/US1: scopeWindow day/yesterday/week', () => {
  const now = new Date(2026, 11, 9, 15, 30, 0, 0).getTime(); // среда 2026-12-09, локально

  const day = scopeWindow('day', now);
  assert.equal(day.since, new Date(2026, 11, 9, 0, 0, 0, 0).getTime());
  assert.equal(day.since, startOfLocalDay(now));
  assert.equal(day.until, null);

  const y = scopeWindow('yesterday', now);
  assert.equal(y.since, new Date(2026, 11, 8, 0, 0, 0, 0).getTime());
  assert.equal(y.until, day.since - 1, 'полные прошлые сутки, включительно');

  const w = scopeWindow('week', now);
  const ws = new Date(w.since);
  assert.equal(ws.getDay(), 1, 'неделя начинается с понедельника');
  assert.equal(ws.getHours(), 0);
  assert.equal(ws.getMinutes(), 0);
  assert.equal(w.until, null);
  assert.ok(w.since <= y.since && w.since <= day.since);
});

test('005/US2: scopeWindow week в понедельник начинается с сегодняшней полуночи', () => {
  const monday = new Date(2026, 11, 7, 9, 0, 0, 0).getTime(); // понедельник 2026-12-07
  assert.equal(new Date(monday).getDay(), 1, 'проверка фикстуры: это понедельник');
  const w = scopeWindow('week', monday);
  assert.equal(w.since, startOfLocalDay(monday));
  assert.equal(w.until, null);
});

test('005/US1: --scope all агрегирует сессии разных проектов', (t) => {
  const fx = writeFixture({
    projects: [
      { id: 'pa', worktree: '/tmp/proj-a', name: 'proj-a' },
      { id: 'pb', worktree: '/tmp/proj-b', name: 'proj-b' },
    ],
    sessions: [
      { id: 's1', projectId: 'pa', timeCreated: 2_000, directory: '/tmp/proj-a' },
      { id: 's2', projectId: 'pb', timeCreated: 3_000, directory: '/tmp/proj-b' },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's2', modelId: 'model-b' },
    ],
  });
  t.after(() => fx.cleanup());

  const db = openReadOnly(fx.dbPath);
  try {
    const r = aggregate(db, allProjectsScope('all'), defaultOpts({ db: fx.dbPath, scope: 'all' }));
    assert.equal(r.totals.sessions, 2, 'видны сессии обоих проектов');
    assert.equal(r.models.length, 2);
    assert.equal(r.project.all, true);
    assert.equal(r.window.scope, 'all');

    const { project } = resolveProject(db, '/tmp/proj-a');
    const one = aggregate(db, project, defaultOpts({ db: fx.dbPath }));
    assert.equal(one.totals.sessions, 1, 'одиночный проект не подмешивает чужое');
  } finally {
    db.close();
  }
});

test('005/US3: --scope all без окна и с окном отбирает по time_created', (t) => {
  const fx = writeFixture({
    projects: [
      { id: 'pa', worktree: '/tmp/proj-a', name: 'proj-a' },
      { id: 'pb', worktree: '/tmp/proj-b', name: 'proj-b' },
    ],
    sessions: [
      { id: 's1', projectId: 'pa', timeCreated: 2_000, directory: '/tmp/proj-a' },
      { id: 's2', projectId: 'pb', timeCreated: 9_000, directory: '/tmp/proj-b' },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's2', modelId: 'model-b' },
    ],
  });
  t.after(() => fx.cleanup());

  const db = openReadOnly(fx.dbPath);
  try {
    const all = aggregate(db, allProjectsScope('all'), defaultOpts({ db: fx.dbPath, scope: 'all' }));
    assert.equal(all.totals.sessions, 2);

    const win = aggregate(db, allProjectsScope('all'), defaultOpts({ db: fx.dbPath, scope: 'all', since: 5_000, until: 10_000 }));
    assert.equal(win.totals.sessions, 1);
    assert.equal(win.models.length, 1);
    assert.equal(win.models[0].key, 'prov/model-b');
  } finally {
    db.close();
  }
});

// 010/US2: границы окна считаются без Math.min(...arr) — большая выборка не роняет отчёт.
test('010/US2: 130 000 сессий — границы окна считаются без переполнения стека', (t) => {
  const N = 130_000;
  const sessions = [];
  for (let i = 0; i < N; i++) sessions.push({ id: `s${i}`, timeCreated: 1_000 + i });
  const fx = writeFixture({ sessions, messages: [], parts: [] });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.totals.sessions, N);
  assert.equal(r.window.first, 1_000, 'first = минимум time_created');
  assert.equal(r.window.last, 1_000 + (N - 1) + 1_000, 'last = максимум time_updated');
});

// 011/US3: проект находится, только если каталог запуска внутри его worktree.
test('011/US3: подкаталог проекта находит проект, общий предок — нет', (t) => {
  const fx = writeFixture({
    projects: [
      { id: 'pa', worktree: '/tmp/proj-a', name: 'proj-a' },
      { id: 'pb', worktree: '/tmp/proj-b', name: 'proj-b' },
    ],
    sessions: [
      { id: 's1', projectId: 'pa', timeCreated: 2_000, directory: '/tmp/proj-a' },
      { id: 's2', projectId: 'pb', timeCreated: 3_000, directory: '/tmp/proj-b' },
    ],
    messages: [],
  });
  t.after(() => fx.cleanup());

  const db = openReadOnly(fx.dbPath);
  try {
    const sub = resolveProject(db, '/tmp/proj-a/sub');
    assert.deepEqual(sub.project.ids, ['pa'], 'подкаталог находит свой проект');
    assert.equal(sub.project.name, 'proj-a');

    const ancestor = resolveProject(db, '/tmp');
    assert.equal(ancestor.project.viaFallback, true, 'общий предок не подмешивает проект');
    assert.deepEqual(ancestor.project.ids, []);
  } finally {
    db.close();
  }
});

// 011/US4: внутренняя деталь сессий не несёт мёртвого поля title.
test('011/US4: sessionsDetail не содержит поле title', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1' }],
  });
  t.after(() => fx.cleanup());

  const r = build(fx, { internal: true });
  assert.ok(r.sessionsDetail.length >= 1);
  for (const s of r.sessionsDetail) assert.ok(!('title' in s), 'нет мёртвого title');
});
// 012/FR-001/FR-003/FR-005: загрузки скиллов выносятся из other и считаются по модели.
test('012/FR-001/FR-005: корзина skill и загрузки по модели', (t) => {
  const fx = writeFixture({
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', timeCreated: 3_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a' },
      { id: 'm2', sessionId: 's2', modelId: 'model-b' },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'skill', input: { id: 'openspec' } },
      { messageId: 'm1', sessionId: 's1', name: 'skill', input: { id: 'browser' } },
      { messageId: 'm1', sessionId: 's1', name: 'skill', input: { id: 'browser' } },
      { messageId: 'm1', sessionId: 's1', name: 'read' },
      { messageId: 'm2', sessionId: 's2', name: 'skill' },
      { messageId: 'm2', sessionId: 's2', name: 'shell' },
    ],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  const a = r.models.find((m) => m.key === 'prov/model-a');
  const b = r.models.find((m) => m.key === 'prov/model-b');

  assert.equal(a.tools.buckets.skill, 3, 'три загрузки скиллов');
  assert.equal(a.tools.buckets.other, 0, 'skill не падает в other');
  assert.deepEqual(
    a.skills,
    [{ id: 'browser', calls: 2 }, { id: 'openspec', calls: 1 }],
    'сортировка по загрузкам, затем по id',
  );
  assert.equal(b.tools.buckets.skill, 1);
  assert.deepEqual(b.skills, [{ id: 'unknown', calls: 1 }], 'без id — unknown');
  assert.deepEqual(r.skills, [
    { id: 'browser', calls: 2 }, { id: 'openspec', calls: 1 }, { id: 'unknown', calls: 1 },
  ], 'сводка по области');
  assert.equal(a.tools.buckets.skill + a.tools.buckets.read + a.tools.buckets.other, a.tools.total, 'суммы корзин сходятся');
});

// 013: пер-инструментные токены и деньги; единица — шаг (ответ), мульти-вызов даёт пересчёт.
function toolTokensFixture() {
  return writeFixture({
    project: { id: 'ptt', worktree: '/tmp/tool-tokens', name: 'tool-tokens' },
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', timeCreated: 3_000 },
    ],
    messages: [
      // m1 — шаг с двумя вызовами (read + shell), токены засчитаны обоим.
      { id: 'm1', sessionId: 's1', modelId: 'model-a', tokens: { input: 100, output: 40, reasoning: 10 }, cost: 0.5 },
      // m2 — шаг с одним вызовом.
      { id: 'm2', sessionId: 's1', modelId: 'model-a', tokens: { input: 20, output: 5 }, cost: 0.1 },
      { id: 'm3', sessionId: 's2', modelId: 'model-b', tokens: { input: 30, output: 5 }, cost: 0.2 },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'read' },
      { messageId: 'm1', sessionId: 's1', name: 'shell' },
      { messageId: 'm2', sessionId: 's1', name: 'read' },
      { messageId: 'm3', sessionId: 's2', name: 'edit' },
    ],
  });
}

test('013/US1/FR-001/FR-003: пер-инструментные токены = сумма токенов шагов с инструментом', (t) => {
  const fx = toolTokensFixture();
  t.after(() => fx.cleanup());
  const r = build(fx);

  const read = r.toolTokens.find((x) => x.name === 'read');
  assert.equal(read.calls, 2);
  assert.deepEqual(read.tokens, { input: 120, output: 45, reasoning: 10, cacheRead: 0, cacheWrite: 0 });
  const shell = r.toolTokens.find((x) => x.name === 'shell');
  assert.equal(shell.calls, 1);
  assert.deepEqual(shell.tokens, { input: 100, output: 40, reasoning: 10, cacheRead: 0, cacheWrite: 0 });

  // Рейтинг по токенам на вызов: shell (150) > read (87.5) > edit (35).
  assert.deepEqual(r.toolTokens.map((x) => x.name), ['shell', 'read', 'edit']);

  // FR-004: разрез по модели — у каждой свой набор инструментов.
  const a = r.models.find((m) => m.key === 'prov/model-a');
  assert.deepEqual(a.toolTokens.map((x) => x.name), ['shell', 'read']);
  assert.equal(a.toolTokens.find((x) => x.name === 'read').tokens.input, 120);
  assert.deepEqual(r.models.find((m) => m.key === 'prov/model-b').toolTokens.map((x) => x.name), ['edit']);

  // FR-005: мульти-вызов засчитан обоим — сумма по инструментам превышает итог модели.
  const sumTools = a.toolTokens.reduce((n, x) => n + x.tokens.input + x.tokens.output + x.tokens.reasoning, 0);
  assert.ok(sumTools > a.tokens.input + a.tokens.output + a.tokens.reasoning);
});

test('013/US2/FR-006/FR-007: стоимость по инструментам и по модели из стоимости шагов', (t) => {
  const fx = toolTokensFixture();
  t.after(() => fx.cleanup());
  const r = build(fx);

  assert.equal(r.models.find((m) => m.key === 'prov/model-a').cost, 0.6);
  assert.equal(r.models.find((m) => m.key === 'prov/model-b').cost, 0.2);
  assert.equal(r.cost.total, 0.8);

  const read = r.cost.byTool.find((x) => x.name === 'read');
  assert.equal(read.calls, 2);
  assert.equal(read.cost, 0.6);
  assert.equal(read.costPerCall, 0.3);
  assert.equal(r.cost.byTool.find((x) => x.name === 'shell').costPerCall, 0.5);

  // Сортировка по стоимости на вызов убыв.: shell > read > edit.
  assert.deepEqual(r.cost.byTool.map((x) => x.name), ['shell', 'read', 'edit']);
  // Пересчёт мульти-вызовов: сумма по инструментам превышает итог области.
  assert.ok(r.cost.byTool.reduce((n, x) => n + x.cost, 0) > r.cost.total);
});

test('013/US3: отсутствие стоимости даёт вклад 0 и пометку о частичных данных', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1' }],
    messages: [{ id: 'm1', sessionId: 's1', noCost: true }],
    parts: [{ messageId: 'm1', sessionId: 's1', name: 'read' }],
  });
  t.after(() => fx.cleanup());

  const r = build(fx);
  assert.equal(r.source.partial, true);
  assert.equal(r.cost.total, 0);
  assert.equal(r.cost.byTool.find((x) => x.name === 'read').cost, 0);
  assert.match(renderMarkdown(r), /частичных данных/);
});

