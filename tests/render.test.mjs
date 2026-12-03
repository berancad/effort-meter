import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, openReadOnly, resolveProject, renderMarkdown, renderHtml } from '../effort-meter.mjs';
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