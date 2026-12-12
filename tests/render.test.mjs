import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aggregate, openReadOnly, resolveProject, renderMarkdown, renderHtml, allProjectsScope } from '../effort-meter.mjs';
import { writeFixture } from './helpers/fixture.mjs';
import { defaultOpts } from './helpers/run-cli.mjs';

function build() {
  const fx = writeFixture({
    project: { id: 'p1', worktree: '/tmp/render-project', name: 'render-project' },
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', parentId: 's1', timeCreated: 3_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a', tokens: { input: 100, output: 20 } },
      { id: 'm2', sessionId: 's2', modelId: 'model-a', tokens: { input: 50, output: 10 } },
      { id: 'm3', sessionId: 's1', modelId: 'model-b', tokens: { input: 30, output: 5 } },
    ],
    parts: [
      { messageId: 'm1', sessionId: 's1', name: 'read' },
      { messageId: 'm1', sessionId: 's1', name: 'shell', status: 'error' },
      { messageId: 'm2', sessionId: 's2', name: 'edit' },
      { messageId: 'm3', sessionId: 's1', name: 'grep' },
    ],
  });
  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, fx.projectPath);
    return { fx, result: aggregate(db, project, defaultOpts({ db: fx.dbPath, project: fx.projectPath })) };
  } finally {
    db.close();
  }
}

test('US3: три формата содержат одни и те же агрегаты', (t) => {
  const { fx, result } = build();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  const json = JSON.parse(JSON.stringify(result));

  assert.equal(json.totals.steps, result.totals.steps);
  for (const m of result.models) {
    assert.match(md, new RegExp(m.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(html, new RegExp(m.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(md, new RegExp(`\\| \\*\\*${m.effortIndex}\\*\\* \\|`));
    assert.match(html, new RegExp(`>${m.effortIndex}</strong>`));
  }
  assert.match(md, new RegExp(String(result.totals.steps)));
  assert.match(html, new RegExp(String(result.totals.steps)));
});

test('US3: базис, период, источник и digest есть в md и html', (t) => {
  const { fx, result } = build();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);

  for (const body of [md, html]) {
    assert.match(body, /наблюдательн/i);
    assert.match(body, /Окно|период/i);
    assert.match(body, new RegExp(result.source.digest));
    assert.match(body, /Как читать цифры/);
  }
  assert.match(md, /\*\*Основа сравнения: наблюдательная\*\*/);
});

test('US3: HTML самодостаточен и не делает внешних запросов', (t) => {
  const { fx, result } = build();
  t.after(() => fx.cleanup());

  const html = renderHtml(result);
  assert.match(html, /<style>/);
  assert.doesNotMatch(html, /https?:\/\//i);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+href=/i);
  assert.doesNotMatch(html, /<img[^>]+src=/i);
  assert.match(html, /<!doctype html>/i);
});

test('US3: Markdown содержит таблицу моделей и ограничения', (t) => {
  const { fx, result } = build();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  assert.match(md, /\| модель \| Effort \|/);
  assert.match(md, /медиана действий\/задача/);
  assert.match(md, /ошибки %/);
  assert.match(md, /p90/);
  assert.match(md, /Атрибуция задачи/);
  assert.match(renderHtml(result), /Атрибуция задачи/);
});

test('US2: пустой отчёт объясняет отсутствие данных', () => {
  const fx = writeFixture({ sessions: [], messages: [], parts: [] });
  let result;
  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, fx.projectPath);
    result = aggregate(db, project, defaultOpts({ db: fx.dbPath }));
  } finally {
    db.close();
    fx.cleanup();
  }
  assert.match(renderMarkdown(result), /не найдено активности/);
  assert.match(renderHtml(result), /не найдено активности/);
});

// 004: фикстура с N моделями (каждая — отдельная задача с растущим числом вызовов).
function buildScale(n) {
  const counts = [1, 3, 6, 10, 15, 21];
  const sessions = [];
  const messages = [];
  const parts = [];
  for (let i = 0; i < n; i++) {
    const id = `s${i}`;
    const mid = `m${i}`;
    const model = `model-${String.fromCharCode(97 + i)}`;
    sessions.push({ id, timeCreated: 2_000 + i * 1_000 });
    messages.push({ id: mid, sessionId: id, modelId: model, tokens: { input: 10 * (i + 1), output: 5 } });
    for (let j = 0; j < counts[i]; j++) parts.push({ messageId: mid, sessionId: id, name: 'read' });
  }
  const fx = writeFixture({
    project: { id: 'ps', worktree: '/tmp/scale-render', name: 'scale-render' },
    sessions, messages, parts,
  });
  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, fx.projectPath);
    return { fx, result: aggregate(db, project, defaultOpts({ db: fx.dbPath, project: fx.projectPath })) };
  } finally {
    db.close();
  }
}

test('004/US2: md и html показывают уровень и число перцентиля (≥4 моделей)', (t) => {
  const { fx, result } = buildScale(4);
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  for (const body of [md, html]) {
    assert.match(body, /· топ \d+ %/, 'рядом с уровнем должно быть число перцентиля');
  }
  for (const label of ['Слабый', 'Умеренный', 'Тяжёлый', 'Очень тяжёлый']) {
    assert.match(md, new RegExp(label));
  }
});

test('004/US2: при <4 моделях метка подавлена, перцентиль показан', (t) => {
  const { fx, result } = buildScale(3);
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  assert.match(md, /· топ \d+ %/);
  assert.match(md, /—/, 'подавленная метка должна быть прочерком');
  assert.match(html, /band-neutral/, 'html использует нейтральный класс');
});

test('004/US2/FR-007: JSON несёт перцентиль и индекс рядом с failed %', (t) => {
  const { fx, result } = buildScale(3);
  t.after(() => fx.cleanup());

  const json = JSON.parse(JSON.stringify(result));
  for (const m of json.modelsByEffort) {
    assert.ok(Number.isInteger(m.effortPercentile));
    assert.equal(m.effortBand, null);
  }
  const md = renderMarkdown(result);
  const html = renderHtml(result);
  assert.match(md, /ошибки %/, 'индекс публикуется рядом с failed %');
  assert.match(html, /ошибки|Надёжност|failed/i);
});

test('004/US3: README и «Как читать цифры» называют K=42 и квартильные уровни', (t) => {
  const { fx, result } = buildScale(4);
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  for (const body of [md, html]) {
    assert.match(body, /a\+42|K = 42|K=42/, 'формула должна нести K=42');
    assert.match(body, /квартил/i, 'уровни должны описываться как квартили');
    assert.match(body, /перцентил/i);
    assert.doesNotMatch(body, /\$\{r\./, 'в отчёте нет неразвёрнутых шаблонов');
  }
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /K=42/);
  assert.match(readme, /квартил/i);
});

// 005: отчёт по всем проектам несёт область и период.
function buildAll() {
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
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const db = openReadOnly(fx.dbPath);
  try {
    const result = aggregate(db, allProjectsScope('day'), defaultOpts({ db: fx.dbPath, scope: 'day', since: midnight.getTime() }));
    return { fx, result };
  } finally {
    db.close();
  }
}

test('005/US3: отчёт по всем проектам несёт область и период в md/html/json', (t) => {
  const { fx, result } = buildAll();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  assert.match(md, /# Effort Meter — все проекты/);
  assert.match(md, /- Область: все проекты \(`--scope day`\)/);
  assert.match(md, /- Период: текущие сутки/);
  assert.doesNotMatch(md, /- Проект:/);
  assert.match(html, /<dt>Область<\/dt>/);
  assert.match(html, /<dt>Период<\/dt>/);
  assert.match(html, /все проекты/);

  const json = JSON.parse(JSON.stringify(result));
  assert.equal(json.project.all, true);
  assert.equal(json.project.scope, 'day');
  assert.equal(json.project.worktree, null);
  assert.equal(json.window.scope, 'day');
  assert.ok(json.models.every((m) => ['prov/model-a', 'prov/model-b'].includes(m.key)));
});

// 009: медиана токенов на задачу в главной таблице (единица и атрибуция — как у действий).
test('009/US1: главная таблица несёт медиану токенов на задачу', (t) => {
  const { fx, result } = build();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  for (const body of [md, html]) {
    assert.match(body, /медиана токенов\/задача/, 'заголовок колонки токенов/задача');
  }

  // Задача s1 (+субагент s2) доминируется model-a: 100+20 + 50+10 + 30+5 = 215.
  const a = result.modelsByEffort.find((m) => m.key === 'prov/model-a');
  assert.equal(a.medTokens, 215, 'токены задачи = input+output+reasoning, включая субагента');
  assert.match(md, /\| 215 \|/);
  assert.match(html, /215/);

  const json = JSON.parse(JSON.stringify(result));
  assert.equal(json.modelsByEffort.find((m) => m.key === 'prov/model-a').medTokens, 215);

  const b = result.modelsByEffort.find((m) => m.key === 'prov/model-b');
  assert.equal(b.medTokens, 0, 'модель без задач — 0');
});
// 012: секция скиллов в md/html и поле skills в json.
function buildSkills() {
  const fx = writeFixture({
    project: { id: 'psk', worktree: '/tmp/skill-render', name: 'skill-render' },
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
      { messageId: 'm2', sessionId: 's2', name: 'read' },
    ],
  });
  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, fx.projectPath);
    return { fx, result: aggregate(db, project, defaultOpts({ db: fx.dbPath, project: fx.projectPath })) };
  } finally {
    db.close();
  }
}

test('012/US1/US2: секция скиллов есть в md/html с разбивкой по моделям', (t) => {
  const { fx, result } = buildSkills();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  assert.match(md, /## Скиллы/);
  assert.match(html, /<h2>Скиллы<\/h2>/);
  for (const body of [md, html]) {
    assert.match(body, /openspec/, 'id скилла виден');
    assert.match(body, /skill/, 'корзина skill в раскладке инструментов');
  }
  assert.match(md, /\| скилл \| загрузок \|/);
  assert.match(md, /скиллы не загружались/, 'модель без скиллов поясняется');

  const json = JSON.parse(JSON.stringify(result));
  assert.deepEqual(json.skills, [{ id: 'openspec', calls: 1 }]);
  assert.deepEqual(json.models.find((m) => m.key === 'prov/model-b').skills, []);
});

test('012/US3/FR-006: без загрузок скиллов секция говорит «нет загрузок»', (t) => {
  const { fx, result } = build();
  t.after(() => fx.cleanup());

  assert.equal(result.skills.length, 0);
  assert.match(renderMarkdown(result), /нет загрузок скиллов/);
  assert.match(renderHtml(result), /нет загрузок скиллов/);
});

// 013: пер-инструментные токены и блок «Деньги» в отчёте.
function buildToolTokens() {
  const fx = writeFixture({
    project: { id: 'ptt', worktree: '/tmp/tool-render', name: 'tool-render' },
    sessions: [
      { id: 's1', timeCreated: 2_000 },
      { id: 's2', timeCreated: 3_000 },
    ],
    messages: [
      { id: 'm1', sessionId: 's1', modelId: 'model-a', tokens: { input: 100, output: 40, reasoning: 10 }, cost: 0.5 },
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
  const db = openReadOnly(fx.dbPath);
  try {
    const { project } = resolveProject(db, fx.projectPath);
    return { fx, result: aggregate(db, project, defaultOpts({ db: fx.dbPath, project: fx.projectPath })) };
  } finally {
    db.close();
  }
}

test('013/US1/US2: секции токенов и денег есть в md/html, поля — в json', (t) => {
  const { fx, result } = buildToolTokens();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  assert.match(md, /## Токены по инструментам/);
  assert.match(md, /## Деньги/);
  assert.match(html, /<h2>Токены по инструментам<\/h2>/);
  assert.match(html, /<h2>Деньги<\/h2>/);
  for (const body of [md, html]) {
    assert.match(body, /токенов\/вызов/);
    assert.match(body, /превышать итог модели/, 'оговорка про пересчёт мульти-вызовов');
  }

  // Рейтинг строк: shell (150/вызов) раньше read (87.5/вызов).
  const shellRow = md.indexOf('| `shell` | 1 |');
  const readRow = md.indexOf('| `read` | 2 |');
  assert.ok(shellRow >= 0 && readRow >= 0 && shellRow < readRow, 'инструменты отсортированы по токенам на вызов');

  const json = JSON.parse(JSON.stringify(result));
  assert.deepEqual(json.toolTokens.map((x) => x.name), ['shell', 'read', 'edit']);
  assert.equal(json.cost.total, 0.8);
  assert.deepEqual(json.cost.byTool.map((x) => x.name), ['shell', 'read', 'edit']);
  assert.equal(json.models.find((m) => m.key === 'prov/model-a').cost, 0.6);
  assert.ok(Array.isArray(json.models.find((m) => m.key === 'prov/model-b').toolTokens));
});

test('013/US2/FR-008: деньги — USD с двумя знаками и оговоркой про прайс', (t) => {
  const { fx, result } = buildToolTokens();
  t.after(() => fx.cleanup());

  const md = renderMarkdown(result);
  const html = renderHtml(result);
  assert.match(md, /\$0,80/, 'итог по области');
  assert.match(md, /\$0,20/, 'итог по инструменту edit');
  assert.match(html, /\$0,80/);
  assert.match(md, /не биллинг/);
  assert.match(html, /не биллинг/);
});

test('013/US3/FR-010: проект без вызовов инструментов — секции явно пусты, без ошибки', (t) => {
  const fx = writeFixture({
    sessions: [{ id: 's1', timeCreated: 2_000 }],
    messages: [{ id: 'm1', sessionId: 's1', modelId: 'model-a', tokens: { input: 5, output: 1 } }],
    parts: [],
  });
  t.after(() => fx.cleanup());

  const db = openReadOnly(fx.dbPath);
  let result;
  try {
    const { project } = resolveProject(db, fx.projectPath);
    result = aggregate(db, project, defaultOpts({ db: fx.dbPath, project: fx.projectPath }));
  } finally {
    db.close();
  }

  assert.equal(result.toolTokens.length, 0);
  assert.equal(result.cost.byTool.length, 0);
  assert.equal(result.cost.total, 0);
  assert.match(renderMarkdown(result), /нет вызовов инструментов/);
  assert.match(renderMarkdown(result), /нет данных о стоимости/);
  assert.match(renderHtml(result), /нет вызовов инструментов/);
  assert.match(renderHtml(result), /нет данных о стоимости/);
});
