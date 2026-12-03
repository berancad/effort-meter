#!/usr/bin/env node
// effort-meter — Effort Meter: прототип CLI-отчёта о усилиях моделей в OpenCode.
//
// Читает локальную базу OpenCode SQLite ТОЛЬКО НА ЧТЕНИЕ и пишет разделяемый
// наблюдательный отчёт об усилиях по каждой модели для одного проекта.
//
// Запуск:
//   ./effort-meter.mjs --project ~/Documents/ask --out reports/ask.md
//   ./effort-meter.mjs --project ~/Documents/ask --format html
//   ./effort-meter.mjs --format json --stdout
//
// Всё считается из реальных строк сессий; в базу ничего не пишется.

import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------
// Аргументы командной строки
// ---------------------------------------------------------------------------

const HELP = `Effort Meter (effort-meter) — отчёт об усилиях моделей по локальным сессиям OpenCode

Использование: effort-meter.mjs [опции]

Опции:
  --project <dir>    Корень проекта (по умолчанию: текущий каталог); алиас -p
  --db <file>        Путь к opencode.db (по умолчанию: ~/.local/share/opencode/opencode.db)
  --since <when>     Только сессии не раньше времени (ISO-дата или epoch ms)
  --until <when>     Только сессии не позже времени (ISO-дата или epoch ms)
  --out <file>       Путь к отчёту (по умолчанию: reports/<проект>-<дата>.md); алиас -o
  --format <fmt>     md | html | json (по умолчанию: md); алиас -f
  --top <n>          Сколько топ-инструментов на модель, целое ≥ 1 (по умолчанию: 12)
  --span-cap <мин>   Ходы дольше этого считать простоем, число ≥ 0 (по умолчанию: 10)
  --effort-k <n>     Опорная точка кривой усилий a/(a+k), число > 0 (по умолчанию: 40)
  --stdout           Печатать отчёт в stdout вместе с записью в файл
  -h, --help         Показать эту справку (источник не читается)

Коды возврата: 0 — успех, 2 — ошибка ввода (неизвестная опция, битое значение,
недоступный источник). Диагностика идёт в stderr.
Основа: наблюдательная (уже накопленные сессии), без контролируемых прогонов.
Источник: локальная opencode.db и её таблицы сессий/частей, только чтение.
`;

function parseArgs(argv) {
  const intOption = (name, raw, min) => {
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (String(raw).trim() === '' || !Number.isInteger(n) || n < min) {
      throw new Error(`${name}: ожидается целое ≥ ${min}, получено "${raw}"`);
    }
    return n;
  };
  const numOption = (name, raw, { min = null, gt = null } = {}) => {
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (String(raw).trim() === '' || !Number.isFinite(n) || (min != null && n < min) || (gt != null && n <= gt)) {
      const rule = gt != null ? `> ${gt}` : `≥ ${min}`;
      throw new Error(`${name}: ожидается число ${rule}, получено "${raw}"`);
    }
    return n;
  };

  const opts = {
    project: process.cwd(),
    db: path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db'),
    since: null,
    until: null,
    out: null,
    format: 'md',
    top: 12,
    spanCap: 10,
    effortK: 40,
    stdout: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Не задано значение для ${a}`);
      return v;
    };
    switch (a) {
      case '--project': case '-p': opts.project = next(); break;
      case '--db': opts.db = next(); break;
      case '--since': opts.since = parseWhen(next()); break;
      case '--until': opts.until = parseWhen(next()); break;
      case '--out': case '-o': opts.out = next(); break;
      case '--format': case '-f': opts.format = next(); break;
      case '--top': opts.top = next(); break;
      case '--span-cap': opts.spanCap = next(); break;
      case '--effort-k': opts.effortK = next(); break;
      case '--stdout': opts.stdout = true; break;
      case '-h': case '--help': opts.help = true; break;
      default: throw new Error(`Неизвестная опция: ${a}`);
    }
  }
  if (!['md', 'html', 'json'].includes(opts.format)) throw new Error(`Неподдерживаемый формат: ${opts.format}`);
  opts.top = intOption('--top', opts.top, 1);
  opts.spanCap = numOption('--span-cap', opts.spanCap, { min: 0 });
  opts.effortK = numOption('--effort-k', opts.effortK, { gt: 0 });
  return opts;
}

function parseWhen(value) {
  if (/^\d+$/.test(value)) return Number.parseInt(value, 10);
  const t = Date.parse(value);
  if (Number.isNaN(t)) throw new Error(`Не удалось разобрать время: ${value}`);
  return t;
}

// ---------------------------------------------------------------------------
// Мелкие помощники
// ---------------------------------------------------------------------------

const jparse = (text, fallback = null) => {
  if (text == null) return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const pct = (part, whole) => (whole > 0 ? (100 * part) / whole : 0);

function fmtDuration(ms) {
  if (!ms || ms < 0) return '0с';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}м ${sec}с`;
  return `${sec}с`;
}

function fmtInt(n) {
  return new Intl.NumberFormat('ru-RU').format(Math.round(num(n)));
}

function bar(index, width = 10) {
  const filled = Math.max(0, Math.min(width, Math.round((index / 100) * width)));
  return '▓'.repeat(filled) + '░'.repeat(width - filled);
}

function fmtDate(ms) {
  if (!ms) return '—';
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + 'Z';
}

function slugify(s) {
  return s.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';
}

// Уровни Effort Index: ключ (для CSS) и русская подпись.
const BAND_LABEL = { light: 'Слабый', moderate: 'Умеренный', heavy: 'Тяжёлый', veryheavy: 'Очень тяжёлый' };
const BAND_LIST = 'Слабый / Умеренный / Тяжёлый / Очень тяжёлый';
const bandKey = (i) => (i < 25 ? 'light' : i < 50 ? 'moderate' : i < 75 ? 'heavy' : 'veryheavy');

// Квантиль по отсортированному массиву с линейной интерполяцией.
// Пустой массив → 0; q принимается в диапазоне 0..1.
function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Effort Index 0–100: насыщающаяся абсолютная кривая a/(a+K).
function effortIndex(medianActions, k = 40) {
  const median = Number.isFinite(medianActions) ? medianActions : 0;
  const ref = Number.isFinite(k) && k > 0 ? k : 40;
  return Math.round((100 * median) / (median + ref));
}

// Группировка имени инструмента в укрупнённые категории.
function bucketOf(name) {
  switch (name) {
    case 'read': return 'read';
    case 'edit': case 'write': return 'edit';
    case 'grep': return 'grep';
    case 'glob': return 'glob';
    case 'shell': return 'shell';
    default: return 'other';
  }
}

const BUCKETS = ['read', 'edit', 'grep', 'glob', 'shell', 'other'];
// Русские подписи корзин инструментов (кроме имён самих инструментов read/edit/...).
const BUCKET_LABEL = { other: 'прочее' };

// ---------------------------------------------------------------------------
// Доступ к базе
// ---------------------------------------------------------------------------

function openReadOnly(dbPath) {
  if (!fs.existsSync(dbPath)) throw new Error(`База не найдена: ${dbPath}`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  db.exec('PRAGMA query_only = ON;'); // подстраховка
  return db;
}

// Проверки схемы: источник эволюционирует, необязательные таблицы/колонки
// не должны ронять отчёт.
function hasTable(db, name) {
  try {
    return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?").get(name));
  } catch { return false; }
}

function hasColumn(db, table, column) {
  try {
    return db.prepare(`PRAGMA table_info(${table})`).all().some((r) => r.name === column);
  } catch { return false; }
}

function fileDigest(file) {
  try {
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
  } catch { return 'н/д'; }
}

// Ищем строку(и) проекта по каталогу. Один worktree может иметь несколько строк,
// поэтому возвращаем все подходящие project id — агрегат их объединяет.
function resolveProject(db, dir) {
  const abs = path.resolve(dir);
  if (!hasTable(db, 'project')) {
    return {
      project: { worktree: abs, name: path.basename(abs), ids: [], viaFallback: true },
    };
  }
  const rows = db.prepare('SELECT id, worktree, name FROM project').all();
  const counts = new Map(
    db.prepare('SELECT project_id, COUNT(*) c FROM session_v2 GROUP BY project_id').all()
      .map((r) => [r.project_id, r.c]),
  );
  const shape = (list) => {
    const sorted = list.slice().sort(
      (a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || b.worktree.length - a.worktree.length,
    );
    const primary = sorted[0];
    return {
      worktree: primary.worktree,
      name: primary.name || path.basename(primary.worktree),
      ids: sorted.map((r) => r.id),
      viaFallback: false,
    };
  };

  const exact = rows.filter((r) => r.worktree === abs);
  if (exact.length) {
    // Оставляем только дубли, где реально есть сессии, но пустой список не отдаём.
    const withSessions = exact.filter((r) => (counts.get(r.id) || 0) > 0);
    return { project: shape(withSessions.length ? withSessions : exact) };
  }

  const candidates = rows.filter(
    (r) => abs.startsWith(r.worktree + path.sep) || r.worktree.startsWith(abs + path.sep),
  );
  if (candidates.length) return { project: shape(candidates) };

  return {
    project: { worktree: abs, name: path.basename(abs), ids: [], viaFallback: true },
  };
}

// ---------------------------------------------------------------------------
// Агрегация
// ---------------------------------------------------------------------------

function aggregate(db, project, opts) {
  const spanCapMs = Math.max(0, (opts.spanCap ?? 10)) * 60 * 1000;
  let where, params;
  if (project.ids && project.ids.length) {
    where = [`s.project_id IN (${project.ids.map(() => '?').join(',')})`];
    params = [...project.ids];
  } else {
    where = ['s.directory = ?'];
    params = [project.worktree];
  }
  if (opts.since != null) { where.push('s.time_created >= ?'); params.push(opts.since); }
  if (opts.until != null) { where.push('s.time_created <= ?'); params.push(opts.until); }
  const timeFilter = where.join(' AND ');

  const parentExpr = hasColumn(db, 'session_v2', 'parent_id') ? 's.parent_id' : 'NULL AS parent_id';
  const sessions = db.prepare(
    `SELECT s.id, ${parentExpr},
            s.time_created, s.time_updated
       FROM session_v2 s
      WHERE ${timeFilter}
      ORDER BY s.time_created`,
  ).all(...params);

  const messages = db.prepare(
    `SELECT m.id, m.session_id, m.time_created, m.data
       FROM session_message m
      WHERE m.session_id IN (SELECT s.id FROM session_v2 s WHERE ${timeFilter})
        AND m.type = 'assistant'`,
  ).all(...params);

  const partsAvailable = hasTable(db, 'session_part')
    && hasColumn(db, 'session_part', 'message_id')
    && hasColumn(db, 'session_part', 'session_id')
    && hasColumn(db, 'session_part', 'type')
    && hasColumn(db, 'session_part', 'data');
  const parts = partsAvailable
    ? db.prepare(
      `SELECT p.message_id, p.session_id, p.data
         FROM session_part p
        WHERE p.session_id IN (SELECT s.id FROM session_v2 s WHERE ${timeFilter})
          AND p.type = 'tool'`,
    ).all(...params)
    : [];

  // Сообщение -> владелец-модель + вызовы инструментов внутри content.
  // (OpenCode <2.4 держал вызовы в `data.content[]`; >=2.4 — в session_part.)
  const messageMeta = new Map();
  const models = new Map();
  // Частичные данные не должны выглядеть полными: помечаем отчёт.
  let partial = false;

  // Активность по сессиям: позже склеиваем сессии в задачи (родитель + субагенты).
  const sessionStats = new Map();
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  function sessionEntry(id) {
    if (!sessionStats.has(id)) {
      const row = sessionById.get(id);
      sessionStats.set(id, {
        id,
        parentId: row?.parent_id ?? null,
        title: row?.title ?? null,
        steps: 0,
        toolCalls: 0,
        failed: 0,
        generationMs: 0,
        tokens: { input: 0, output: 0, reasoning: 0 },
        modelSteps: new Map(),
      });
    }
    return sessionStats.get(id);
  }
  for (const s of sessions) sessionEntry(s.id);

  function modelEntry(key) {
    if (!models.has(key)) {
      models.set(key, {
        key,
        provider: null,
        id: null,
        sessions: new Set(),
        steps: 0,
        generationMs: 0,
        idleSkipped: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        tools: { total: 0, failed: 0, unfinished: 0, buckets: Object.fromEntries(BUCKETS.map((b) => [b, 0])), names: new Map() },
      });
    }
    return models.get(key);
  }

  for (const m of messages) {
    const data = jparse(m.data, {});
    const model = data.model || {};
    if (!model.id) partial = true;
    if (!data.tokens || typeof data.tokens !== 'object') partial = true;
    const key = model.id ? `${model.providerID || '?'}/${model.id}` : 'unknown/unknown';
    const entry = modelEntry(key);
    entry.provider = model.providerID || entry.provider;
    entry.id = model.id || entry.id;
    entry.sessions.add(m.session_id);
    entry.steps += 1;

    const tk = data.tokens || {};
    const cache = tk.cache || {};
    entry.tokens.input += num(tk.input);
    entry.tokens.output += num(tk.output);
    entry.tokens.reasoning += num(tk.reasoning);
    entry.tokens.cacheRead += num(cache.read);
    entry.tokens.cacheWrite += num(cache.write);

    const created = data.time?.created ?? m.time_created;
    const completed = data.time?.completed;
    let activeMs = 0;
    if (created && completed && completed >= created) {
      const span = completed - created;
      // Долгие интервалы — это простой (сон, зависшая локация), а не работа модели.
      if (span > spanCapMs) entry.idleSkipped += 1;
      else activeMs = span;
    }
    entry.generationMs += activeMs;

    const sEntry = sessionEntry(m.session_id);
    sEntry.steps += 1;
    sEntry.generationMs += activeMs;
    sEntry.tokens.input += num(tk.input);
    sEntry.tokens.output += num(tk.output);
    sEntry.tokens.reasoning += num(tk.reasoning);
    sEntry.modelSteps.set(key, (sEntry.modelSteps.get(key) || 0) + 1);

    // Старая схема (<=2.3): вызовы инструментов внутри content ответа.
    const embedded = [];
    if (Array.isArray(data.content)) {
      for (const c of data.content) {
        if (c && c.type === 'tool') {
          embedded.push({
            name: c.name || 'unknown',
            status: c.state?.status || 'unknown',
            metadata: c.state?.metadata,
          });
        }
      }
    }
    messageMeta.set(m.id, { key, sessionId: m.session_id, embedded });
  }

  // Текущая схема (>=2.4): вызовы инструментов — строки в session_part.
  const partsByMessage = new Map();
  for (const p of parts) {
    const data = jparse(p.data, {});
    if (!partsByMessage.has(p.message_id)) partsByMessage.set(p.message_id, []);
    partsByMessage.get(p.message_id).push({
      name: data.name || 'unknown',
      status: data.state?.status || 'unknown',
      metadata: data.state?.metadata,
    });
  }

  // Учёт вызова инструмента; Code Mode `execute` разбирается на вложенные.
  function recordTool(entry, sEntry, name, status) {
    entry.tools.total += 1;
    sEntry.toolCalls += 1;
    if (status === 'error') { entry.tools.failed += 1; sEntry.failed += 1; }
    else if (status && status !== 'completed') entry.tools.unfinished += 1;
    entry.tools.buckets[bucketOf(name)] += 1;
    entry.tools.names.set(name, (entry.tools.names.get(name) || 0) + 1);
  }

  function recordToolEntry(entry, sEntry, tool) {
    if (tool.name === 'execute') {
      const nested = tool.metadata?.toolCalls;
      if (Array.isArray(nested) && nested.length > 0) {
        for (const call of nested) {
          recordTool(entry, sEntry, call.tool || 'execute', call.status || 'unknown');
        }
        return;
      }
    }
    recordTool(entry, sEntry, tool.name, tool.status);
  }

  for (const [id, meta] of messageMeta) {
    const entry = models.get(meta.key);
    const sEntry = sessionEntry(meta.sessionId);
    const fromParts = partsByMessage.get(id);
    // Приоритет у session_part; для старых сессий — content.
    const list = fromParts && fromParts.length ? fromParts : meta.embedded;
    for (const tool of list) recordToolEntry(entry, sEntry, tool);
  }

  const modelList = [...models.values()]
    .map((e) => ({
      ...e,
      sessions: [...e.sessions],
      tools: { ...e.tools, names: [...e.tools.names.entries()] },
    }))
    .sort((a, b) => b.steps - a.steps || b.tools.total - a.tools.total);

  // --- Задачи: сессия-родитель вместе с субагентами-потомками = одна задача.
  function rootOf(id) {
    let cur = id;
    for (let guard = 0; guard < 1000; guard++) {
      const s = sessionStats.get(cur);
      if (!s || !s.parentId || !sessionStats.has(s.parentId)) return cur;
      cur = s.parentId;
    }
    return cur;
  }

  const tasks = new Map();
  for (const s of sessionStats.values()) {
    const root = rootOf(s.id);
    if (!tasks.has(root)) {
      tasks.set(root, {
        id: root, steps: 0, toolCalls: 0, failed: 0, generationMs: 0, sessions: 0,
        tokens: { input: 0, output: 0, reasoning: 0 },
        modelSteps: new Map(),
      });
    }
    const t = tasks.get(root);
    t.sessions += 1;
    t.steps += s.steps;
    t.toolCalls += s.toolCalls;
    t.failed += s.failed;
    t.generationMs += s.generationMs;
    t.tokens.input += s.tokens.input;
    t.tokens.output += s.tokens.output;
    t.tokens.reasoning += s.tokens.reasoning;
    for (const [k, v] of s.modelSteps) t.modelSteps.set(k, (t.modelSteps.get(k) || 0) + v);
  }

  for (const t of tasks.values()) {
    // Действия = то, что наблюдатель может посчитать: вызовы инструментов + шаги.
    t.actions = t.toolCalls + t.steps;
    let best = null;
    for (const [k, v] of t.modelSteps) if (!best || v > best[1]) best = [k, v];
    t.model = best ? best[0] : 'unknown/unknown';
  }

  // Усилие — на задачу, чтобы объём сессий не доминировал. Индекс использует
  // устойчивую насыщающуюся кривую a/(a+K), поэтому сравним между прогонами.
  const effortK = Number.isFinite(opts.effortK) && opts.effortK > 0 ? opts.effortK : 40;

  for (const m of modelList) {
    const actions = tasks.size
      ? [...tasks.values()].filter((t) => t.model === m.key).map((t) => t.actions).sort((a, b) => a - b)
      : [];
    m.taskActions = actions;
    m.taskCount = actions.length;
    m.medActions = Math.round(quantile(actions, 0.5));
    m.p90Actions = Math.round(quantile(actions, 0.9));
    m.effortIndex = effortIndex(m.medActions, effortK);
    m.effortBand = bandKey(m.effortIndex);
  }
  // Пересортировка моделей по усилию для главного вида.
  const byEffort = [...modelList].sort((a, b) => b.effortIndex - a.effortIndex || b.steps - a.steps);

  const totals = {
    sessions: sessions.length,
    parents: sessions.filter((s) => !s.parent_id).length,
    subagents: sessions.filter((s) => s.parent_id).length,
    steps: messages.length,
    toolCalls: modelList.reduce((n, m) => n + m.tools.total, 0),
    failed: modelList.reduce((n, m) => n + m.tools.failed, 0),
    tokens: modelList.reduce(
      (acc, m) => {
        acc.input += m.tokens.input; acc.output += m.tokens.output;
        acc.reasoning += m.tokens.reasoning;
        acc.cacheRead += m.tokens.cacheRead; acc.cacheWrite += m.tokens.cacheWrite;
        return acc;
      },
      { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
    ),
    generationMs: modelList.reduce((n, m) => n + m.generationMs, 0),
    idleSkipped: modelList.reduce((n, m) => n + m.idleSkipped, 0),
  };

  const first = sessions.length ? Math.min(...sessions.map((s) => s.time_created)) : null;
  const last = sessions.length ? Math.max(...sessions.map((s) => s.time_updated)) : null;

  const allActions = [...tasks.values()].map((t) => t.actions).sort((a, b) => a - b);

  return {
    basis: 'observational',
    project,
    source: { db: opts.db, digest: fileDigest(opts.db), readOnly: true, partial },
    window: { since: opts.since, until: opts.until, first, last },
    spanCapMinutes: opts.spanCap ?? 10,
    effort: {
      unit: 'действия на задачу (вызовы инструментов + шаги)',
      referenceK: effortK,
      tasksInScope: tasks.size,
      medianActions: Math.round(quantile(allActions, 0.5)),
      p90Actions: Math.round(quantile(allActions, 0.9)),
    },
    totals,
    models: modelList,
    modelsByEffort: byEffort,
    top: opts.top,
  };
}

// ---------------------------------------------------------------------------
// Отрисовка Markdown
// ---------------------------------------------------------------------------

function renderMarkdown(r) {
  const L = [];
  const { totals, project } = r;

  L.push(`# Effort Meter — ${project.name || project.worktree}`);
  L.push('');
  L.push('**Основа сравнения: наблюдательная** — агрегация по уже накопленным сессиям, без контролируемых прогонов одной задачи.');
  L.push('');
  L.push(`- Проект: \`${project.worktree}\``);
  L.push(`- Сессии: ${totals.sessions} (родительских: ${totals.parents}, субагентских: ${totals.subagents})`);
  L.push(`- Окно: ${fmtDate(r.window.first)} → ${fmtDate(r.window.last)}`);
  L.push(`- Источник: \`${r.source.db}\` (открыта только на чтение) · отпечаток \`${r.source.digest}\``);
  if (r.source.partial) L.push('- Часть полей источника отсутствовала: значения показаны как `0`/`н/д`, отчёт построен на частичных данных.');
  L.push('');

  if (totals.steps === 0) {
    L.push('_Для этого проекта/окна не найдено активности ассистента._');
    return L.join('\n') + '\n';
  }

  L.push('## Effort Index — итог');
  L.push('');
  L.push(`Одно число на модель: **${r.effort.unit}**, шкала \`100·a/(a+${r.effort.referenceK})\`, уровни ${BAND_LIST}.`);
  L.push(`В выборке: **${fmtInt(r.effort.tasksInScope)}** задач · медиана **${fmtInt(r.effort.medianActions)}** действий на задачу · p90 **${fmtInt(r.effort.p90Actions)}**.`);
  L.push('');
  L.push('| модель | Effort | | уровень | задач | медиана действий/задача | p90 | ошибки % |');
  L.push('|---|---:|:--|:--|---:|---:|---:|---:|');
  for (const m of r.modelsByEffort) {
    const thin = m.taskCount > 0 && m.taskCount < 3 ? '*' : '';
    L.push(`| \`${m.key}\`${thin} | **${m.effortIndex}** | \`${bar(m.effortIndex)}\` | ${BAND_LABEL[m.effortBand]} | ` +
      `${m.taskCount} | ${fmtInt(m.medActions)} | ${fmtInt(m.p90Actions)} | ${pct(m.tools.failed, m.tools.total).toFixed(1)}% |`);
  }
  L.push('');
  L.push('_Effort показывает объём работы, а не качество. Смотрите вместе с «ошибки %» ниже. `*` — меньше 3 задач: ориентировочно._');
  L.push('');

  L.push('## Итого');
  L.push('');
  L.push(`По **${totals.sessions}** сессиям: **${fmtInt(totals.steps)}** шагов · ` +
    `**${fmtInt(totals.toolCalls)}** вызовов инструментов (**${fmtInt(totals.failed)}** с ошибкой, ${pct(totals.failed, totals.toolCalls).toFixed(1)}%) · ` +
    `**${fmtDuration(totals.generationMs)}** чистого времени · ` +
    `**${fmtInt(totals.tokens.input + totals.tokens.output + totals.tokens.reasoning)}** токенов.`);
  if (totals.idleSkipped > 0) {
    L.push('');
    L.push(`_${totals.idleSkipped} ходов длиннее ${r.spanCapMinutes} мин отброшены как простой и не учтены во времени._`);
  }
  L.push('');

  L.push('## Усилия по моделям — суммы');
  L.push('');
  L.push('| модель | сессий | шагов | вызовов | ошибок | время | токены вход | выход | reasoning | кэш чт/зап |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const m of r.models) {
    L.push(`| \`${m.key}\` | ${m.sessions.length} | ${fmtInt(m.steps)} | ${fmtInt(m.tools.total)} | ` +
      `${m.tools.failed} (${pct(m.tools.failed, m.tools.total).toFixed(1)}%) | ${fmtDuration(m.generationMs)} | ` +
      `${fmtInt(m.tokens.input)} | ${fmtInt(m.tokens.output)} | ${fmtInt(m.tokens.reasoning)} | ` +
      `${fmtInt(m.tokens.cacheRead)}/${fmtInt(m.tokens.cacheWrite)} |`);
  }
  L.push('');

  L.push('## Усилия по моделям — на шаг (вспомогательно)');
  L.push('');
  L.push('| модель | вызовов/шаг | ошибок % | время/шаг | токенов/шаг | шагов |');
  L.push('|---|---:|---:|---:|---:|---:|');
  for (const m of r.models) {
    const wall = m.steps > 0 ? m.generationMs / m.steps : 0;
    const tok = m.steps > 0 ? (m.tokens.input + m.tokens.output + m.tokens.reasoning) / m.steps : 0;
    L.push(`| \`${m.key}\` | ${(m.tools.total / Math.max(1, m.steps)).toFixed(2)} | ` +
      `${pct(m.tools.failed, m.tools.total).toFixed(1)}% | ${fmtDuration(wall)} | ${fmtInt(tok)} | ${fmtInt(m.steps)} |`);
  }
  L.push('');

  L.push('## Активность инструментов по моделям (вызовы)');
  L.push('');
  L.push('| модель | read | edit | grep | glob | shell | прочее |');
  L.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const m of r.models) {
    const b = m.tools.buckets;
    L.push(`| \`${m.key}\` | ${b.read} | ${b.edit} | ${b.grep} | ${b.glob} | ${b.shell} | ${b.other} |`);
  }
  L.push('');

  L.push('## Топ инструментов по моделям');
  L.push('');
  for (const m of r.models) {
    L.push(`### \`${m.key}\``);
    L.push('');
    const top = m.tools.names.slice().sort((a, b) => b[1] - a[1]).slice(0, r.top);
    if (!top.length) L.push('- _(вызовов инструментов нет)_');
    for (const [name, calls] of top) L.push(`- \`${name}\` — ${fmtInt(calls)}`);
    L.push('');
  }

  L.push('## Как читать цифры');
  L.push('');
  L.push('- **Основа** — все цифры *наблюдательные*: реальные сессии одного проекта, без контролируемых прогонов одной задачи.');
  L.push('- **Effort Index** — `100·a/(a+K)` по **действиям на задачу**, где задача — это сессия-родитель с субагентами, а действия = вызовы инструментов + шаги. Устойчивая кривая держит число сравнимым между прогонами; `--effort-k` меняет середину шкалы.');
  L.push('- **Время** — сумма длительностей ходов модели (`created → completed` по ответам ассистента), то есть время на выдачу ответа, а не календарный интервал сессии.');
  L.push(`- **Простои** — ходы длиннее ${r.spanCapMinutes} мин отбрасываются как простой (сон, зависшая локация); увеличьте через \`--span-cap\`.`);
  L.push('- **Ошибки** — вызовы инструментов со статусом `error`, доля от всех вызовов; `running` отдельно учитывается как «незавершённые».');
  L.push('- **Субагенты** — дочерние сессии входят в тот же проект; каждой модели засчитывается работа, которую она реально сделала.');
  L.push('- **Атрибуция задачи** — задача целиком засчитывается модели, сделавшей в ней больше всего шагов; работа остальных участников остаётся в суммах по моделям.');
  L.push('- **Code Mode** — вызовы `execute` разбираются на вложенные `toolCalls[]`; сама обёртка не считается.');
  L.push('- **Схема** — вызовы инструментов берутся из `session_part` (OpenCode ≥2.4) и, для старых сессий, из `session_message.data.content[]` (≤2.3); читаются обе.');
  L.push('- **Токены** — вход / выход / reasoning, плюс кэш чтение/запись; стоимость намеренно вне рамок.');
  L.push('- **Только чтение** — база открывается с `readOnly: true` и `PRAGMA query_only`; отчёт никогда не пишет в `opencode.db`.');
  L.push('- **Оговорка** — сессии различаются задачей и длиной, поэтому смотрите **Effort Index** (на задачу), а не суммы.');
  L.push('');

  L.push('## Как выбрать модель');
  L.push('');
  const withSteps = r.models.filter((m) => m.steps > 0);
  if (withSteps.length) {
    const active = withSteps.filter((m) => m.tools.total > 0);
    const pool = active.length ? active : withSteps;
    const lightest = pool.reduce((a, b) => (a.tools.total / a.steps <= b.tools.total / b.steps ? a : b));
    const leanest = withSteps.reduce((a, b) => {
      const ta = (a.tokens.input + a.tokens.output + a.tokens.reasoning) / a.steps;
      const tb = (b.tokens.input + b.tokens.output + b.tokens.reasoning) / b.steps;
      return ta <= tb ? a : b;
    });
    const steadiest = pool.reduce((a, b) => (pct(a.tools.failed, a.tools.total) <= pct(b.tools.failed, b.tools.total) ? a : b));
    L.push(`- Меньше всего вызовов на шаг: \`${lightest.key}\` (${(lightest.tools.total / lightest.steps).toFixed(2)}/шаг).`);
    L.push(`- Меньше всего токенов на шаг: \`${leanest.key}\` (${fmtInt((leanest.tokens.input + leanest.tokens.output + leanest.tokens.reasoning) / leanest.steps)}/шаг).`);
    L.push(`- Наибольшая надёжность: \`${steadiest.key}\` (${pct(steadiest.tools.failed, steadiest.tools.total).toFixed(1)}% ошибок).`);
    const noTools = withSteps.filter((m) => m.tools.total === 0);
    if (noTools.length) {
      L.push(`- Нет вызовов инструментов у: ${noTools.map((m) => `\`${m.key}\``).join(', ')} — исключены из выбора по инструментам.`);
    }
    L.push('');
    L.push('_Выбирайте модель под свой приоритет (объём работы / экономия токенов / надёжность); повторяйте прогон по мере накопления сессий._');
  }
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------------------
// Отрисовка HTML (самодостаточный файл, без внешних ресурсов)
// ---------------------------------------------------------------------------

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderHtml(r) {
  const { totals, project } = r;
  const e = escapeHtml;
  const title = project.name || project.worktree;
  const bar = (i, bandKeyName) =>
    `<span class="bar ${bandKeyName}"><i style="width:${Math.max(0, Math.min(100, i))}%"></i></span>`;

  const H = [];
  H.push('<!doctype html>');
  H.push('<html lang="ru"><head><meta charset="utf-8">');
  H.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  H.push(`<title>Effort Meter — ${e(title)}</title>`);
  H.push('<style>');
  H.push(`
:root{--bg:#f6f8fb;--card:#fff;--ink:#1f2933;--muted:#64748b;--line:#e3e8ef;--blue:#4b7bec;--green:#22a06b;--amber:#f0932b;--red:#e74c3c;}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:32px 20px 64px}
h1{font-size:26px;margin:0 0 6px}
h2{font-size:19px;margin:34px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}
h3{font-size:14px;margin:0 0 8px}
p{margin:8px 0}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;background:#eef2f7;padding:1px 5px;border-radius:4px}
.hero{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:22px 24px}
.basis{margin:6px 0 14px}
.badge{display:inline-block;font-size:12px;font-weight:600;letter-spacing:.02em;background:#e8f0fe;color:var(--blue);border-radius:999px;padding:2px 10px;vertical-align:2px}
dl.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px 24px;margin:0}
dl.meta div{min-width:0}
dt{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
dd{margin:0;overflow-wrap:anywhere}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:6px 24px 20px;margin-top:20px}
table{width:100%;border-collapse:collapse;margin:10px 0;font-size:13.5px}
th,td{padding:7px 9px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted);font-weight:600}
tbody tr:hover{background:#f9fbfe}
.num{text-align:right;font-variant-numeric:tabular-nums}
.tablewrap{overflow-x:auto}
.bar{display:inline-block;width:120px;height:10px;background:#e9edf2;border-radius:5px;overflow:hidden;vertical-align:middle}
.bar i{display:block;height:100%;background:var(--blue)}
.bar.light i{background:var(--green)}
.bar.moderate i{background:var(--blue)}
.bar.heavy i{background:var(--amber)}
.bar.veryheavy i{background:var(--red)}
.pill{display:inline-block;font-size:12px;font-weight:600;border-radius:999px;padding:1px 9px}
.pill.light{background:#e4f6ee;color:var(--green)}
.pill.moderate{background:#e8f0fe;color:var(--blue)}
.pill.heavy{background:#fdeedd;color:var(--amber)}
.pill.veryheavy{background:#fdecea;color:var(--red)}
.note,.muted{color:var(--muted);font-size:13px}
ul.notes{margin:6px 0;padding-left:20px}
ul.notes li{margin:5px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin-top:10px}
.card{border:1px solid var(--line);border-radius:10px;padding:12px 14px;background:#fcfdff}
.card ul{margin:0;padding-left:16px}
.card li{margin:3px 0;font-size:13px}
footer{color:var(--muted);font-size:12px;margin-top:26px;text-align:center}
`);
  H.push('</style></head><body><div class="wrap">');

  // Шапка
  H.push('<header class="hero">');
  H.push(`<h1>Effort Meter — ${e(title)}</h1>`);
  H.push('<p class="basis"><span class="badge">наблюдательная</span> Агрегация по уже накопленным сессиям, без контролируемых прогонов одной задачи.</p>');
  H.push('<dl class="meta">');
  H.push(`<div><dt>Проект</dt><dd><code>${e(project.worktree)}</code></dd></div>`);
  H.push(`<div><dt>Сессии</dt><dd>${totals.sessions} (родительских: ${totals.parents}, субагентских: ${totals.subagents})</dd></div>`);
  H.push(`<div><dt>Окно</dt><dd>${e(fmtDate(r.window.first))} → ${e(fmtDate(r.window.last))}</dd></div>`);
  H.push(`<div><dt>Источник</dt><dd><code>${e(r.source.db)}</code> · отпечаток <code>${e(r.source.digest)}</code></dd></div>`);
  H.push('</dl></header>');
  if (r.source.partial) H.push('<p class="note">Часть полей источника отсутствовала: значения показаны как <code>0</code>/<code>н/д</code>, отчёт построен на частичных данных.</p>');

  if (totals.steps === 0) {
    H.push('<section><p class="muted">Для этого проекта/окна не найдено активности ассистента.</p></section></div></body></html>');
    return H.join('\n') + '\n';
  }

  // Effort Index
  H.push('<section><h2>Effort Index — итог</h2>');
  H.push(`<p>Одно число на модель: <strong>${e(r.effort.unit)}</strong>, шкала <code>100·a/(a+${r.effort.referenceK})</code>, уровни ${BAND_LIST}.</p>`);
  H.push(`<p class="muted">В выборке: <strong>${fmtInt(r.effort.tasksInScope)}</strong> задач · медиана <strong>${fmtInt(r.effort.medianActions)}</strong> действий на задачу · p90 <strong>${fmtInt(r.effort.p90Actions)}</strong>.</p>`);
  H.push('<div class="tablewrap"><table><thead><tr>');
  for (const h of ['модель', 'Effort', 'шкала', 'уровень', 'задач', 'медиана действий/задача', 'p90', 'ошибки %']) {
    H.push(`<th class="${['Effort', 'задач', 'медиана действий/задача', 'p90', 'ошибки %'].includes(h) ? 'num' : ''}">${h}</th>`);
  }
  H.push('</tr></thead><tbody>');
  for (const m of r.modelsByEffort) {
    const thin = m.taskCount > 0 && m.taskCount < 3 ? ' <span class="muted">*</span>' : '';
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code>${thin}</td>`);
    H.push(`<td class="num"><strong>${m.effortIndex}</strong></td>`);
    H.push(`<td>${bar(m.effortIndex, m.effortBand)}</td>`);
    H.push(`<td><span class="pill ${m.effortBand}">${e(BAND_LABEL[m.effortBand])}</span></td>`);
    H.push(`<td class="num">${m.taskCount}</td>`);
    H.push(`<td class="num">${fmtInt(m.medActions)}</td>`);
    H.push(`<td class="num">${fmtInt(m.p90Actions)}</td>`);
    H.push(`<td class="num">${pct(m.tools.failed, m.tools.total).toFixed(1)}%</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div>');
  H.push('<p class="note">Effort показывает объём работы, а не качество. Смотрите вместе с <strong>ошибки&nbsp;%</strong> ниже. <span class="muted">* меньше 3 задач: ориентировочно.</span></p>');
  H.push('</section>');

  // Итого
  H.push('<section><h2>Итого</h2>');
  H.push(`<p>По <strong>${totals.sessions}</strong> сессиям: <strong>${fmtInt(totals.steps)}</strong> шагов · ` +
    `<strong>${fmtInt(totals.toolCalls)}</strong> вызовов инструментов (<strong>${fmtInt(totals.failed)}</strong> с ошибкой, ${pct(totals.failed, totals.toolCalls).toFixed(1)}%) · ` +
    `<strong>${fmtDuration(totals.generationMs)}</strong> чистого времени · ` +
    `<strong>${fmtInt(totals.tokens.input + totals.tokens.output + totals.tokens.reasoning)}</strong> токенов.</p>`);
  if (totals.idleSkipped > 0) {
    H.push(`<p class="muted">${totals.idleSkipped} ходов длиннее ${r.spanCapMinutes} мин отброшены как простой и не учтены во времени.</p>`);
  }
  H.push('</section>');

  // Суммы по моделям
  H.push('<section><h2>Усилия по моделям — суммы</h2><div class="tablewrap"><table><thead><tr>');
  for (const h of ['модель', 'сессий', 'шагов', 'вызовов', 'ошибок', 'время', 'токены вход', 'выход', 'reasoning', 'кэш чт/зап']) {
    H.push(`<th class="${h === 'модель' ? '' : 'num'}">${h}</th>`);
  }
  H.push('</tr></thead><tbody>');
  for (const m of r.models) {
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code></td>`);
    H.push(`<td class="num">${m.sessions.length}</td>`);
    H.push(`<td class="num">${fmtInt(m.steps)}</td>`);
    H.push(`<td class="num">${fmtInt(m.tools.total)}</td>`);
    H.push(`<td class="num">${m.tools.failed} (${pct(m.tools.failed, m.tools.total).toFixed(1)}%)</td>`);
    H.push(`<td class="num">${fmtDuration(m.generationMs)}</td>`);
    H.push(`<td class="num">${fmtInt(m.tokens.input)}</td>`);
    H.push(`<td class="num">${fmtInt(m.tokens.output)}</td>`);
    H.push(`<td class="num">${fmtInt(m.tokens.reasoning)}</td>`);
    H.push(`<td class="num">${fmtInt(m.tokens.cacheRead)}/${fmtInt(m.tokens.cacheWrite)}</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div></section>');

  // На шаг
  H.push('<section><h2>Усилия по моделям — на шаг (вспомогательно)</h2><div class="tablewrap"><table><thead><tr>');
  for (const h of ['модель', 'вызовов/шаг', 'ошибок %', 'время/шаг', 'токенов/шаг', 'шагов']) {
    H.push(`<th class="${h === 'модель' ? '' : 'num'}">${h}</th>`);
  }
  H.push('</tr></thead><tbody>');
  for (const m of r.models) {
    const wall = m.steps > 0 ? m.generationMs / m.steps : 0;
    const tok = m.steps > 0 ? (m.tokens.input + m.tokens.output + m.tokens.reasoning) / m.steps : 0;
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code></td>`);
    H.push(`<td class="num">${(m.tools.total / Math.max(1, m.steps)).toFixed(2)}</td>`);
    H.push(`<td class="num">${pct(m.tools.failed, m.tools.total).toFixed(1)}%</td>`);
    H.push(`<td class="num">${fmtDuration(wall)}</td>`);
    H.push(`<td class="num">${fmtInt(tok)}</td>`);
    H.push(`<td class="num">${fmtInt(m.steps)}</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div></section>');

  // Корзины инструментов
  H.push('<section><h2>Активность инструментов по моделям (вызовы)</h2><div class="tablewrap"><table><thead><tr>');
  for (const h of ['модель', 'read', 'edit', 'grep', 'glob', 'shell', 'прочее']) {
    H.push(`<th class="${h === 'модель' ? '' : 'num'}">${h}</th>`);
  }
  H.push('</tr></thead><tbody>');
  for (const m of r.models) {
    const b = m.tools.buckets;
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code></td>`);
    for (const k of ['read', 'edit', 'grep', 'glob', 'shell', 'other']) H.push(`<td class="num">${b[k]}</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div></section>');

  // Топ инструментов
  H.push('<section><h2>Топ инструментов по моделям</h2><div class="grid">');
  for (const m of r.models) {
    H.push('<div class="card">');
    H.push(`<h3><code>${e(m.key)}</code></h3>`);
    const top = m.tools.names.slice().sort((a, b) => b[1] - a[1]).slice(0, r.top);
    if (!top.length) H.push('<p class="muted">вызовов инструментов нет</p>');
    else {
      H.push('<ul>');
      for (const [name, calls] of top) H.push(`<li><code>${e(name)}</code> — ${fmtInt(calls)}</li>`);
      H.push('</ul>');
    }
    H.push('</div>');
  }
  H.push('</div></section>');

  // Как читать цифры
  H.push('<section><h2>Как читать цифры</h2><ul class="notes">');
  const notes = [
    ['Основа', 'все цифры <em>наблюдательные</em>: реальные сессии одного проекта, без контролируемых прогонов одной задачи.'],
    ['Effort Index', `\`100·a/(a+K)\` по <strong>действиям на задачу</strong>, где задача — это сессия-родитель с субагентами, а действия = вызовы инструментов + шаги. Устойчивая кривая держит число сравнимым между прогонами; \`--effort-k\` меняет середину шкалы.`],
    ['Время', 'сумма длительностей ходов модели (`created → completed` по ответам ассистента), то есть время на выдачу ответа, а не календарный интервал сессии.'],
    ['Простои', `ходы длиннее ${r.spanCapMinutes} мин отбрасываются как простой (сон, зависшая локация); увеличьте через \`--span-cap\`.`],
    ['Ошибки', 'вызовы инструментов со статусом `error`, доля от всех вызовов; `running` отдельно учитывается как «незавершённые».'],
    ['Субагенты', 'дочерние сессии входят в тот же проект; каждой модели засчитывается работа, которую она реально сделала.'],
    ['Атрибуция задачи', 'задача целиком засчитывается модели, сделавшей в ней больше всего шагов; работа остальных участников остаётся в суммах по моделям.'],
    ['Code Mode', 'вызовы `execute` разбираются на вложенные `toolCalls[]`; сама обёртка не считается.'],
    ['Схема', 'вызовы инструментов берутся из `session_part` (OpenCode ≥2.4) и, для старых сессий, из `session_message.data.content[]` (≤2.3); читаются обе.'],
    ['Токены', 'вход / выход / reasoning, плюс кэш чтение/запись; стоимость намеренно вне рамок.'],
    ['Только чтение', 'база открывается с `readOnly: true` и `PRAGMA query_only`; отчёт никогда не пишет в `opencode.db`.'],
    ['Оговорка', 'сессии различаются задачей и длиной, поэтому смотрите <strong>Effort Index</strong> (на задачу), а не суммы.'],
  ];
  for (const [k, v] of notes) {
    // Разворачиваем inline-`code` и несколько намеренно разрешённых тегов.
    const html = e(v).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/&lt;(\/?)(strong|em)&gt;/g, '<$1$2>');
    H.push(`<li><strong>${e(k)}</strong> — ${html}</li>`);
  }
  H.push('</ul></section>');

  // Как выбрать модель
  H.push('<section><h2>Как выбрать модель</h2>');
  const withSteps = r.models.filter((m) => m.steps > 0);
  if (withSteps.length) {
    const active = withSteps.filter((m) => m.tools.total > 0);
    const pool = active.length ? active : withSteps;
    const lightest = pool.reduce((a, b) => (a.tools.total / a.steps <= b.tools.total / b.steps ? a : b));
    const leanest = withSteps.reduce((a, b) => {
      const ta = (a.tokens.input + a.tokens.output + a.tokens.reasoning) / a.steps;
      const tb = (b.tokens.input + b.tokens.output + b.tokens.reasoning) / b.steps;
      return ta <= tb ? a : b;
    });
    const steadiest = pool.reduce((a, b) => (pct(a.tools.failed, a.tools.total) <= pct(b.tools.failed, b.tools.total) ? a : b));
    H.push('<ul class="notes">');
    H.push(`<li>Меньше всего вызовов на шаг: <code>${e(lightest.key)}</code> (${(lightest.tools.total / lightest.steps).toFixed(2)}/шаг).</li>`);
    H.push(`<li>Меньше всего токенов на шаг: <code>${e(leanest.key)}</code> (${fmtInt((leanest.tokens.input + leanest.tokens.output + leanest.tokens.reasoning) / leanest.steps)}/шаг).</li>`);
    H.push(`<li>Наибольшая надёжность: <code>${e(steadiest.key)}</code> (${pct(steadiest.tools.failed, steadiest.tools.total).toFixed(1)}% ошибок).</li>`);
    const noTools = withSteps.filter((m) => m.tools.total === 0);
    if (noTools.length) {
      H.push(`<li>Нет вызовов инструментов у: ${noTools.map((m) => `<code>${e(m.key)}</code>`).join(', ')} — исключены из выбора по инструментам.</li>`);
    }
    H.push('</ul>');
    H.push('<p class="note">Выбирайте модель под свой приоритет (объём работы / экономия токенов / надёжность); повторяйте прогон по мере накопления сессий.</p>');
  } else {
    H.push('<p class="muted">Нет активности моделей для сравнения.</p>');
  }
  H.push('</section>');

  H.push(`<footer>Effort Meter · наблюдательный отчёт · источник <code>${e(r.source.db)}</code></footer>`);
  H.push('</div></body></html>');
  return H.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Точка входа
// ---------------------------------------------------------------------------

function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (err) { console.error(`ошибка: ${err.message}\n`); process.stderr.write(HELP); process.exit(2); }
  if (opts.help) { process.stdout.write(HELP); return; }

  try {
    if (opts.since != null && opts.until != null && opts.since > opts.until) {
      console.error('предупреждение: --since позже --until — выборка будет пустой');
    }

    const digestBefore = fileDigest(opts.db);
    const db = openReadOnly(opts.db);
    let result;
    try {
      const { project } = resolveProject(db, opts.project);
      const resolved = { ...project, resolvedVia: project.viaFallback ? 'каталог (нет строки проекта)' : 'строка проекта' };
      result = aggregate(db, resolved, opts);
    } finally {
      db.close();
    }
    const digestAfter = fileDigest(opts.db);
    result.source.digestBefore = digestBefore;
    result.source.digestAfter = digestAfter;
    result.source.unchanged = digestBefore === digestAfter;

    const stamp = new Date().toISOString().slice(0, 10);
    const ext = opts.format === 'json' ? 'json' : opts.format === 'html' ? 'html' : 'md';
    const outPath = opts.out || path.join('reports', `${slugify(result.project.name || path.basename(result.project.worktree))}-${stamp}.${ext}`);

    const body = opts.format === 'json'
      ? JSON.stringify(result, null, 2) + '\n'
      : opts.format === 'html' ? renderHtml(result) : renderMarkdown(result);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, body);

    if (opts.stdout) process.stdout.write(body);

    const { totals } = result;
    console.error(
      `отчёт: ${outPath}\n` +
      `проект: ${result.project.worktree}\n` +
      `моделей: ${result.models.length} · сессий: ${totals.sessions} (${totals.parents}+${totals.subagents}) · шагов: ${totals.steps} · вызовов: ${totals.toolCalls} (${totals.failed} с ошибкой)\n` +
      `отпечаток БД: ${digestBefore} → ${digestAfter} (${result.source.unchanged ? 'без изменений' : 'изменена другими процессами'})`,
    );
  } catch (err) {
    console.error(`ошибка: ${err.message}`);
    process.exit(2);
  }
}

// Запускаем CLI только при прямом вызове файла: тесты импортируют функции.
const invokedDirectly = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
  : false;
if (invokedDirectly) main();

export {
  parseArgs,
  parseWhen,
  bucketOf,
  quantile,
  effortIndex,
  bandKey,
  fmtDuration,
  fmtInt,
  fmtDate,
  slugify,
  openReadOnly,
  hasTable,
  hasColumn,
  fileDigest,
  resolveProject,
  aggregate,
  renderMarkdown,
  renderHtml,
  main,
  BUCKETS,
};
