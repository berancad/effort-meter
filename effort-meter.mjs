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
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

// Дефолт таймаута одного контролируемого прогона (режим run / `/effort-bench`): 1 час.
const DEFAULT_RUN_TIMEOUT_SEC = 3600;

// ---------------------------------------------------------------------------
// Аргументы командной строки
// ---------------------------------------------------------------------------

const HELP = `Effort Meter (effort-meter) — отчёт об усилиях моделей по локальным сессиям OpenCode

Использование: effort-meter.mjs [run] [опции]

Режимы:
  (без run)          Построить отчёт по базе (наблюдательный или контролируемый)
  run                Прогнать одну задачу по моделям в одинаковых условиях

Опции отчёта:
  --basis <b>        observational | controlled (по умолчанию: observational)
  --task <file|name> Задача: файл .md или имя манифеста (для --basis controlled)
  --controls-dir <d> Каталог манифестов и рабочих пространств (по умолчанию: reports/controlled)
  --project <dir>    Корень проекта (по умолчанию: текущий каталог); алиас -p
  --scope <s>        Область: project | all | day | yesterday | week (по умолчанию: project)
                     project — один проект (--project); all — все проекты;
                     day/yesterday/week — все проекты за текущие сутки / вчера /
                     с начала недели (понедельник)
  --db <file>        Путь к opencode.db (по умолчанию: ~/.local/share/opencode/opencode.db)
  --since <when>     Только сессии не раньше времени (ISO-дата или epoch ms)
  --until <when>     Только сессии не позже времени (ISO-дата или epoch ms)
  --out <file>       Путь к отчёту (по умолчанию: reports/<проект>-<дата>.md); алиас -o
  --format <fmt>     md | html | json (по умолчанию: md); алиас -f
  --top <n>          Сколько топ-инструментов на модель, целое ≥ 1 (по умолчанию: 12)
  --span-cap <мин>   Ходы дольше этого считать простоем, число ≥ 0 (по умолчанию: 10)
  --effort-k <n>     Опорная точка кривой усилий a/(a+k), число > 0 (по умолчанию: 42)
  --stdout           Печатать отчёт в stdout вместе с записью в файл

Опции режима run:
  --task <file>      Файл задачи (markdown + frontmatter); обязателен
  --models <list>    Модели через запятую (provider/model); алиас -m
  --model <m>        Одна модель (можно повторять)
  --ref <gitref>     Ref старта (по умолчанию: frontmatter ref или HEAD)
  --repo <dir>       Репозиторий для worktree (по умолчанию: --project или cwd)
  --opencode <path>  Исполняемый файл OpenCode (иначе env EFFORT_METER_OPENCODE, PATH)
  --timeout <сек>    Таймаут одного прогона (по умолчанию: ${DEFAULT_RUN_TIMEOUT_SEC})
  --concurrency <n>  Число параллельных прогонов, целое ≥ 1 (по умолчанию: по числу моделей)
  --keep-workspaces  Не удалять рабочие пространства прогонов

  -h, --help         Показать эту справку (источник не читается)

Коды возврата: 0 — успех, 2 — ошибка ввода (неизвестная опция, битое значение,
недоступный источник/ref/OpenCode), 130 — прогон прерван по SIGINT (манифест сохранён).
Диагностика идёт в stderr.
Основы сравнения: наблюдательная (уже накопленные сессии) и контролируемая
(одна задача, прогнанная по моделям из чистого worktree на одном ref).
Источник: локальная opencode.db и её таблицы сессий/частей, только чтение.
`;

// Область выборки: один проект или все проекты. Пресеты периода всегда означают «все проекты».
const SCOPE_VALUES = ['project', 'all', 'day', 'yesterday', 'week'];
const PERIOD_SCOPES = ['day', 'yesterday', 'week'];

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
    mode: 'report',
    project: process.cwd(),
    projectGiven: false,
    scope: 'project',
    db: path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db'),
    since: null,
    until: null,
    out: null,
    format: 'md',
    top: 12,
    spanCap: 10,
    effortK: 42,
    stdout: false,
    help: false,
    // Контролируемые прогоны
    basis: 'observational',
    task: null,
    controlsDir: null,
    repo: null,
    ref: null,
    opencode: null,
    timeout: null,
    concurrency: null,
    keepWorkspaces: false,
    models: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Не задано значение для ${a}`);
      return v;
    };
    if (a === 'run' || a === 'report') { opts.mode = a; continue; }
    switch (a) {
      case '--project': case '-p': opts.project = next(); opts.projectGiven = true; break;
      case '--scope': opts.scope = next(); break;
      case '--db': opts.db = next(); break;
      case '--since': opts.since = parseWhen(next()); break;
      case '--until': opts.until = parseWhen(next()); break;
      case '--out': case '-o': opts.out = next(); break;
      case '--format': case '-f': opts.format = next(); break;
      case '--top': opts.top = next(); break;
      case '--span-cap': opts.spanCap = next(); break;
      case '--effort-k': opts.effortK = next(); break;
      case '--basis': opts.basis = next(); break;
      case '--task': opts.task = next(); break;
      case '--controls-dir': opts.controlsDir = next(); break;
      case '--repo': opts.repo = next(); break;
      case '--ref': opts.ref = next(); break;
      case '--opencode': opts.opencode = next(); break;
      case '--timeout': opts.timeout = next(); break;
      case '--concurrency': opts.concurrency = next(); break;
      case '--keep-workspaces': opts.keepWorkspaces = true; break;
      case '--models': case '-m':
        opts.models.push(...next().split(',').map((s) => s.trim()).filter(Boolean));
        break;
      case '--model': opts.models.push(next()); break;
      case '--stdout': opts.stdout = true; break;
      case '-h': case '--help': opts.help = true; break;
      default: throw new Error(`Неизвестная опция: ${a}`);
    }
  }
  if (!['md', 'html', 'json'].includes(opts.format)) throw new Error(`Неподдерживаемый формат: ${opts.format}`);
  if (!['observational', 'controlled'].includes(opts.basis)) throw new Error(`Неизвестный базис: ${opts.basis} (ожидается observational|controlled)`);
  if (!SCOPE_VALUES.includes(opts.scope)) throw new Error(`Неизвестная область: ${opts.scope} (ожидается ${SCOPE_VALUES.join('|')})`);
  if (opts.scope !== 'project') {
    if (opts.projectGiven) throw new Error(`--project несовместим со --scope ${opts.scope}: область — все проекты`);
    if (opts.basis === 'controlled') throw new Error(`--scope ${opts.scope} применим только к наблюдательному отчёту`);
  }
  if (PERIOD_SCOPES.includes(opts.scope) && (opts.since != null || opts.until != null)) {
    throw new Error(`--since/--until несовместимы со --scope ${opts.scope}: окно задаётся пресетом`);
  }
  opts.top = intOption('--top', opts.top, 1);
  opts.spanCap = numOption('--span-cap', opts.spanCap, { min: 0 });
  opts.effortK = numOption('--effort-k', opts.effortK, { gt: 0 });
  if (opts.timeout != null) opts.timeout = intOption('--timeout', opts.timeout, 1);
  if (opts.concurrency != null) opts.concurrency = intOption('--concurrency', opts.concurrency, 1);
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

// Деньги: USD, 2 знака (решение discovery `decision-cost-currency`).
const MONEY_FMT = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtMoney = (x) => `$${MONEY_FMT.format(num(x))}`;
// Цена шага — float; 6 знаков хватает для USD и убирает мусор в JSON.
const round6 = (x) => Math.round(num(x) * 1e6) / 1e6;
const tokensSum = (t) => num(t?.input) + num(t?.output) + num(t?.reasoning);
const tokensPerCall = (t) => (t.calls > 0 ? tokensSum(t.tokens) / t.calls : 0);

// Рейтинг инструментов: по токенам на вызов убыв., затем по имени.
function sortByTokensPerCall(arr) {
  return arr.slice().sort((a, b) => tokensPerCall(b) - tokensPerCall(a) || a.name.localeCompare(b.name));
}
// Деньги: по стоимости на вызов убыв., затем по имени.
function sortByCostPerCall(arr) {
  return arr.slice().sort((a, b) => {
    const ca = a.calls > 0 ? a.cost / a.calls : 0;
    const cb = b.calls > 0 ? b.cost / b.calls : 0;
    return cb - ca || a.name.localeCompare(b.name);
  });
}

function bar(index, width = 10) {
  const filled = Math.max(0, Math.min(width, Math.round((index / 100) * width)));
  return '▓'.repeat(filled) + '░'.repeat(width - filled);
}

function fmtDate(ms) {
  if (!ms) return '—';
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + 'Z';
}

// Локальное время без зоны — для запрошенного окна (полуночь пресетов не должна уезжать в UTC).
function fmtLocal(ms) {
  if (ms == null) return '—';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Человекочитаемый период запрошенного окна (для all-режимов).
function scopePeriodLabel(r) {
  const { scope, since, until } = r.window;
  if (scope === 'day') return `текущие сутки (с ${fmtLocal(since)})`;
  if (scope === 'yesterday') return `вчера (${fmtLocal(since)} — ${fmtLocal(until)})`;
  if (scope === 'week') return `текущая неделя, с понедельника (с ${fmtLocal(since)})`;
  if (since != null && until != null) return `${fmtLocal(since)} — ${fmtLocal(until)}`;
  if (since != null) return `с ${fmtLocal(since)}`;
  if (until != null) return `по ${fmtLocal(until)}`;
  return 'всё время';
}

function slugify(s) {
  return s.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';
}

// Уровни Effort Index: ключ (для CSS) и русская подпись.
const BAND_LABEL = { light: 'Слабый', moderate: 'Умеренный', heavy: 'Тяжёлый', veryheavy: 'Очень тяжёлый' };
const BAND_LIST = 'Слабый / Умеренный / Тяжёлый / Очень тяжёлый';

// Уровень — квартиль перцентиля позиции модели в отчёте (не значение индекса).
// Перцентиль относителен ко всей популяции отчёта, поэтому считается пост-процессом.
const MIN_MODELS_FOR_LABELS = 4;
const bandFromPercentile = (p) => (p <= 25 ? 'veryheavy' : p <= 50 ? 'heavy' : p <= 75 ? 'moderate' : 'light');

// Назначает `effortPercentile` и `effortBand` по позиции моделей отчёта. Модели с
// равной медианой образуют одну группу и получают одинаковые значения; при числе
// моделей меньше MIN_MODELS_FOR_LABELS текстовые метки подавляются (`effortBand: null`).
function assignBands(models) {
  const ordered = [...models].sort((a, b) => (b.medActions ?? 0) - (a.medActions ?? 0));
  const n = ordered.length;
  const showLabels = n >= MIN_MODELS_FOR_LABELS;
  let i = 0;
  while (i < n) {
    const start = i;
    const med = ordered[i].medActions ?? 0;
    while (i < n && (ordered[i].medActions ?? 0) === med) i++;
    const p = Math.round((100 * ((start + 1) + i)) / (2 * n));
    for (let j = start; j < i; j++) {
      ordered[j].effortPercentile = p;
      ordered[j].effortBand = showLabels ? bandFromPercentile(p) : null;
    }
  }
  return models;
}

// Подпись уровня для текстовых форматов: «Тяжёлый · топ 50 %» или «— · топ 100 %».
const bandCell = (m) =>
  `${m.effortBand ? BAND_LABEL[m.effortBand] : '—'} · топ ${m.effortPercentile} %`;

// Квантиль по отсортированному массиву с линейной интерполяцией.
// Пустой массив → 0; q принимается в диапазоне 0..1.
function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Effort Index 0–100: насыщающаяся абсолютная кривая a/(a+K).
function effortIndex(medianActions, k = 42) {
  const median = Number.isFinite(medianActions) ? medianActions : 0;
  const ref = Number.isFinite(k) && k > 0 ? k : 42;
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
    case 'skill': return 'skill';
    default: return 'other';
  }
}

const BUCKETS = ['read', 'edit', 'grep', 'glob', 'shell', 'skill', 'other'];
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

  // Проект находим, только если каталог запуска лежит внутри его worktree («запуск из
  // подкаталога»). Обратное направление (cwd — общий предок проектов) неоднозначно:
  // молча брать проект по числу сессий нельзя, для сводки по проектам есть --scope all.
  const candidates = rows.filter((r) => abs.startsWith(r.worktree + path.sep));
  if (candidates.length) return { project: shape(candidates) };

  return {
    project: { worktree: abs, name: path.basename(abs), ids: [], viaFallback: true },
  };
}

// ---------------------------------------------------------------------------
// Область и периоды (--scope)
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

// Локальная полночь суток, в которые попадает `now` (устойчиво к DST).
function startOfLocalDay(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Окно для пресета периода. `until = null` — открытая верхняя граница («сейчас»).
// `project`/`all` окно задают явные --since/--until и сюда не попадают.
function scopeWindow(scope, now) {
  const today = startOfLocalDay(now);
  if (scope === 'day') return { since: today, until: null };
  if (scope === 'yesterday') return { since: startOfLocalDay(today - DAY_MS), until: today - 1 };
  if (scope === 'week') {
    const d = new Date(today);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Пн=0 … Вс=6
    return { since: d.getTime(), until: null };
  }
  return { since: null, until: null };
}

// Синтетический проект «все проекты»: агрегат без фильтра по project_id/directory.
function allProjectsScope(scope) {
  return { all: true, worktree: null, name: 'все проекты', ids: [], viaFallback: false, scope };
}

// Резолвит область отчёта: либо один проект, либо все проекты с окном пресета.
// Возвращает окно `{ since, until }`, которое использует `aggregate`.
function resolveScope(db, opts, now = Date.now()) {
  if (opts.scope === 'project') {
    return {
      project: { ...resolveProject(db, opts.project).project, all: false, scope: 'project' },
      since: opts.since,
      until: opts.until,
    };
  }
  const win = scopeWindow(opts.scope, now);
  return {
    project: allProjectsScope(opts.scope),
    since: opts.scope === 'all' ? opts.since : win.since,
    until: opts.scope === 'all' ? opts.until : win.until,
  };
}

// ---------------------------------------------------------------------------
// Агрегация
// ---------------------------------------------------------------------------

function aggregate(db, project, opts) {
  const spanCapMs = Math.max(0, (opts.spanCap ?? 10)) * 60 * 1000;
  let where, params;
  if (project.all) {
    // Область «все проекты»: без фильтра по проекту, только окно по времени.
    // `1=1` держит запросы валидными, пока окно не задано.
    where = ['1=1'];
    params = [];
  } else if (project.sessionIds && project.sessionIds.length) {
    // Контролируемый базис: явный набор сессий прогонов.
    where = [`s.id IN (${project.sessionIds.map(() => '?').join(',')})`];
    params = [...project.sessionIds];
  } else if (project.ids && project.ids.length) {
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
        steps: 0,
        toolCalls: 0,
        failed: 0,
        unfinished: 0,
        generationMs: 0,
        idleSkipped: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        modelSteps: new Map(),
        buckets: Object.fromEntries(BUCKETS.map((b) => [b, 0])),
        names: new Map(),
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
        skills: new Map(),
        // Пер-инструментные токены и стоимость: шаг приписывается каждому инструменту шага.
        toolTokens: new Map(),
        cost: 0,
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

    // Стоимость ответа — из уже посчитанного OpenCode значения; своего прайса нет.
    if (typeof data.cost !== 'number') partial = true;
    entry.cost += num(data.cost);
    // Токены и стоимость шага приписываются каждому инструменту этого ответа (единица — шаг).
    const stepTokens = {
      input: num(tk.input), output: num(tk.output), reasoning: num(tk.reasoning),
      cacheRead: num(cache.read), cacheWrite: num(cache.write),
    };
    const stepCost = num(data.cost);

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
    if (created && completed && completed >= created && completed - created > spanCapMs) sEntry.idleSkipped += 1;
    sEntry.tokens.input += num(tk.input);
    sEntry.tokens.output += num(tk.output);
    sEntry.tokens.reasoning += num(tk.reasoning);
    sEntry.tokens.cacheRead += num(cache.read);
    sEntry.tokens.cacheWrite += num(cache.write);
    sEntry.modelSteps.set(key, (sEntry.modelSteps.get(key) || 0) + 1);

    // Старая схема (<=2.3): вызовы инструментов внутри content ответа.
    const embedded = [];
    if (Array.isArray(data.content)) {
      for (const c of data.content) {
        if (c && c.type === 'tool') {
          embedded.push({
            name: c.name || 'unknown',
            status: c.state?.status || 'unknown',
            input: c.state?.input,
            metadata: c.state?.metadata,
          });
        }
      }
    }
    messageMeta.set(m.id, { key, sessionId: m.session_id, embedded, stepTokens, stepCost });
  }

  // Текущая схема (>=2.4): вызовы инструментов — строки в session_part.
  const partsByMessage = new Map();
  for (const p of parts) {
    const data = jparse(p.data, {});
    if (!partsByMessage.has(p.message_id)) partsByMessage.set(p.message_id, []);
    partsByMessage.get(p.message_id).push({
      name: data.name || 'unknown',
      status: data.state?.status || 'unknown',
      input: data.state?.input,
      metadata: data.state?.metadata,
    });
  }

  // Учёт вызова инструмента; Code Mode `execute` разбирается на вложенные.
  function recordTool(entry, sEntry, name, status, input, stepTokens, stepCost) {
    entry.tools.total += 1;
    sEntry.toolCalls += 1;
    if (status === 'error') { entry.tools.failed += 1; sEntry.failed += 1; }
    else if (status && status !== 'completed') { entry.tools.unfinished += 1; sEntry.unfinished += 1; }
    const b = bucketOf(name);
    entry.tools.buckets[b] += 1;
    sEntry.buckets[b] += 1;
    entry.tools.names.set(name, (entry.tools.names.get(name) || 0) + 1);
    sEntry.names.set(name, (sEntry.names.get(name) || 0) + 1);
    // Токены и стоимость шага приписываются инструменту (сумма по инструментам может превышать итог).
    if (!entry.toolTokens.has(name)) entry.toolTokens.set(name, { tokens: emptyTokens(), cost: 0 });
    const tt = entry.toolTokens.get(name);
    addTokens(tt.tokens, stepTokens);
    tt.cost += num(stepCost);
    // Загрузка скилла: id берётся из входа вызова; без него — «unknown».
    if (name === 'skill') {
      const id = typeof input?.id === 'string' && input.id ? input.id : 'unknown';
      entry.skills.set(id, (entry.skills.get(id) || 0) + 1);
    }
  }

  function recordToolEntry(entry, sEntry, tool, stepTokens, stepCost) {
    if (tool.name === 'execute') {
      const nested = tool.metadata?.toolCalls;
      if (Array.isArray(nested) && nested.length > 0) {
        for (const call of nested) {
          recordTool(entry, sEntry, call.tool || 'execute', call.status || 'unknown', call.input, stepTokens, stepCost);
        }
        return;
      }
    }
    recordTool(entry, sEntry, tool.name, tool.status, tool.input, stepTokens, stepCost);
  }

  for (const [id, meta] of messageMeta) {
    const entry = models.get(meta.key);
    const sEntry = sessionEntry(meta.sessionId);
    const fromParts = partsByMessage.get(id);
    // Приоритет у session_part; для старых сессий — content.
    const list = fromParts && fromParts.length ? fromParts : meta.embedded;
    for (const tool of list) recordToolEntry(entry, sEntry, tool, meta.stepTokens, meta.stepCost);
  }

  const modelList = [...models.values()]
    .map((e) => ({
      ...e,
      sessions: [...e.sessions],
      tools: { ...e.tools, names: [...e.tools.names.entries()] },
      skills: [...e.skills.entries()].map(([id, calls]) => ({ id, calls }))
        .sort((a, b) => b.calls - a.calls || a.id.localeCompare(b.id)),
      toolTokens: sortByTokensPerCall([...e.tools.names.entries()].map(([name, calls]) => ({
        name, calls, tokens: (e.toolTokens.get(name) || { tokens: emptyTokens() }).tokens,
      }))),
      cost: round6(e.cost),
    }))
    .sort((a, b) => b.steps - a.steps || b.tools.total - a.tools.total);

  // Пер-инструментные суммы по области: токены (по видам) и деньги.
  const toolTokenTotals = new Map();
  const toolCostTotals = new Map();
  for (const e of models.values()) {
    for (const [name, calls] of e.tools.names) {
      const tt = e.toolTokens.get(name) || { tokens: emptyTokens(), cost: 0 };
      const tkAcc = toolTokenTotals.get(name) || { name, calls: 0, tokens: emptyTokens() };
      tkAcc.calls += calls;
      addTokens(tkAcc.tokens, tt.tokens);
      toolTokenTotals.set(name, tkAcc);
      const cAcc = toolCostTotals.get(name) || { name, calls: 0, cost: 0 };
      cAcc.calls += calls;
      cAcc.cost += tt.cost;
      toolCostTotals.set(name, cAcc);
    }
  }
  const toolTokens = sortByTokensPerCall([...toolTokenTotals.values()]);
  const cost = {
    total: round6([...models.values()].reduce((n, e) => n + e.cost, 0)),
    byTool: sortByCostPerCall([...toolCostTotals.values()].map((c) => ({
      name: c.name, calls: c.calls, cost: round6(c.cost),
      costPerCall: c.calls > 0 ? round6(c.cost / c.calls) : 0,
    }))),
  };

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
  const effortK = Number.isFinite(opts.effortK) && opts.effortK > 0 ? opts.effortK : 42;

  for (const m of modelList) {
    const mine = tasks.size ? [...tasks.values()].filter((t) => t.model === m.key) : [];
    const actions = mine.map((t) => t.actions).sort((a, b) => a - b);
    m.taskActions = actions;
    m.taskCount = actions.length;
    m.medActions = Math.round(quantile(actions, 0.5));
    m.p90Actions = Math.round(quantile(actions, 0.9));
    // Токены на задачу — та же единица и атрибуция, что у действий; без кэша.
    m.medTokens = Math.round(quantile(
      mine.map((t) => t.tokens.input + t.tokens.output + t.tokens.reasoning).sort((a, b) => a - b),
      0.5,
    ));
    m.effortIndex = effortIndex(m.medActions, effortK);
  }
  // Пересортировка моделей по усилию для главного вида.
  const byEffort = [...modelList].sort((a, b) => b.effortIndex - a.effortIndex || b.steps - a.steps);
  // Уровень и перцентиль — по позиции среди моделей этого отчёта.
  assignBands(byEffort);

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

  // Скиллы по области отчёта: сумма загрузок по id (та же сортировка, что у модели).
  const skillTotals = new Map();
  for (const m of modelList) for (const s of m.skills) skillTotals.set(s.id, (skillTotals.get(s.id) || 0) + s.calls);
  const skills = [...skillTotals.entries()].map(([id, calls]) => ({ id, calls }))
    .sort((a, b) => b.calls - a.calls || a.id.localeCompare(b.id));

  // reduce, а не Math.min(...arr): раскрытие большого массива в аргументы упирается
  // в лимит стека и роняет отчёт на выборках в сотни тысяч сессий.
  const first = sessions.length ? sessions.reduce((m, s) => Math.min(m, s.time_created), Infinity) : null;
  const last = sessions.length ? sessions.reduce((m, s) => Math.max(m, s.time_updated), -Infinity) : null;

  const allActions = [...tasks.values()].map((t) => t.actions).sort((a, b) => a - b);

  return {
    basis: opts.basis || 'observational',
    project,
    source: { db: opts.db, digest: fileDigest(opts.db), readOnly: true, partial },
    window: { since: opts.since, until: opts.until, first, last, scope: opts.scope },
    spanCapMinutes: opts.spanCap ?? 10,
    effort: {
      unit: 'действия на задачу (вызовы инструментов + шаги)',
      referenceK: effortK,
      tasksInScope: tasks.size,
      medianActions: Math.round(quantile(allActions, 0.5)),
      p90Actions: Math.round(quantile(allActions, 0.9)),
    },
    totals,
    skills,
    toolTokens,
    cost,
    models: modelList,
    modelsByEffort: byEffort,
    top: opts.top,
    ...(opts.internal
      ? { sessionsDetail: [...sessionStats.values()].map((s) => ({ ...s, names: [...s.names.entries()] })) }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// Контролируемые прогоны: задача, манифест, работа с git
// ---------------------------------------------------------------------------

function parseFrontmatter(content) {
  const text = String(content).replace(/^\uFEFF/, '');
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const mm = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (mm) meta[mm[1].toLowerCase()] = mm[2].trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

function readTaskFile(file) {
  if (!file) throw new Error('Не задан файл задачи: --task <file>');
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    throw new Error(`Файл задачи не найден или нечитаем: ${file}`);
  }
  const { meta, body } = parseFrontmatter(raw);
  const text = body.trim();
  if (!text) throw new Error(`Файл задачи пуст (нет текста задания): ${file}`);
  // Имя из frontmatter очищаем так же, как запасное: иначе `name: ../../x` уводит путь
  // манифеста и worktree за пределы каталога прогонов. `.`/`..` slugify пропускает.
  let name = slugify(meta.name || path.basename(file).replace(/\.[^.]+$/, ''));
  if (name === '.' || name === '..') name = 'task';
  const models = (meta.models || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const timeoutSec = /^\d+$/.test(meta.timeout || '') ? Number.parseInt(meta.timeout, 10) : null;
  const concurrency = /^\d+$/.test(meta.concurrency || '') ? Number.parseInt(meta.concurrency, 10) : null;
  return {
    name,
    file,
    text,
    sha256: createHash('sha256').update(text).digest('hex'),
    ref: meta.ref || null,
    repo: meta.repo || null,
    models,
    timeoutSec,
    concurrency,
  };
}

function resolveOpencode(explicit) {
  const find = (c) => {
    if (c.includes(path.sep)) return fs.existsSync(c) ? c : null;
    const r = spawnSync('which', [c], { encoding: 'utf8' });
    return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
  };
  // Явный выбор (флаг или переменная) не подменяем автопоиском: иначе опечатка в пути
  // тихо запускает другой бинарь с другими версией и флагами.
  const requested = explicit || process.env.EFFORT_METER_OPENCODE;
  if (requested) {
    const found = find(requested);
    if (!found) throw new Error(`OpenCode CLI не найден по заданному пути: ${requested}`);
    return found;
  }
  const found = find('opencode') || find('/Applications/OpenCode.app/Contents/Resources/opencode-cli');
  if (found) return found;
  throw new Error('OpenCode CLI не найден: задайте --opencode <путь> или EFFORT_METER_OPENCODE');
}

function gitRun(repo, args) {
  const res = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  if (res.error) throw res.error;
  return { code: res.status, stdout: (res.stdout || '').trim(), stderr: (res.stderr || '').trim() };
}

function resolveGitRef(repo, ref) {
  const inside = gitRun(repo, ['rev-parse', '--is-inside-work-tree']);
  if (inside.code !== 0 || inside.stdout !== 'true') throw new Error(`Не git-репозиторий: ${repo}`);
  const r = gitRun(repo, ['rev-parse', '--verify', `${ref}^{commit}`]);
  if (r.code !== 0 || !r.stdout) throw new Error(`Недоступный ref "${ref}" в ${repo}`);
  return r.stdout;
}

function createWorkspace(repo, commit, dir) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  const r = gitRun(repo, ['worktree', 'add', '--detach', dir, commit]);
  if (r.code !== 0) throw new Error(`Не удалось создать рабочее пространство: ${r.stderr || r.stdout}`);
}

function removeWorkspace(repo, dir) {
  try { gitRun(repo, ['worktree', 'remove', '--force', dir]); } catch { /* игнор */ }
  try { gitRun(repo, ['worktree', 'prune']); } catch { /* игнор */ }
}

function loadManifest(file) {
  if (!fs.existsSync(file)) return null;
  return jparse(fs.readFileSync(file, 'utf8'), null);
}

function resolveManifestFile(opts) {
  const controlsDir = path.resolve(opts.controlsDir || 'reports/controlled');
  if (!opts.task) throw new Error('Для контролируемого отчёта нужен --task <file|name>');
  const raw = opts.task;
  if (raw.endsWith('.json') && fs.existsSync(raw)) return raw;
  if (!raw.endsWith('.json') && fs.existsSync(raw)) {
    const task = readTaskFile(raw);
    return path.join(controlsDir, `${task.name}.json`);
  }
  const direct = path.join(controlsDir, `${raw}.json`);
  if (fs.existsSync(direct)) return direct;
  if (fs.existsSync(raw)) return raw;
  return direct;
}

function saveManifest(file, manifest) {
  const abs = path.resolve(file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2) + '\n');
  fs.renameSync(tmp, abs);
}

function collectSessionsInDir(db, dir, sinceMs) {
  return db.prepare(
    'SELECT id FROM session_v2 WHERE directory = ? AND time_created >= ? ORDER BY time_created',
  ).all(dir, sinceMs).map((r) => r.id);
}

// Один прогон модели: спавн OpenCode, сбор сессий, статус.
// Запуск одного прогона: `opencode run` в рабочем пространстве, сбор сессий.
// Асинхронно (007): прогоны могут идти параллельно и отменяться по SIGINT.
// Ребёнок регистрируется в `active` — множестве детей для отмены.
const CHILD_BUFFER_CAP = 64 * 1024 * 1024;

function appendCapped(buf, chunk) {
  const next = buf + chunk;
  return next.length > CHILD_BUFFER_CAP ? next.slice(-CHILD_BUFFER_CAP) : next;
}

function runModel({ opencode, model, taskText, title, cwd, timeoutSec, dbPath, startedAt, active }) {
  return new Promise((resolve) => {
    const child = spawn(opencode, [
      'run', '--model', model, '--title', title, '--auto', '--format', 'json', taskText,
    ], {
      cwd,
      env: { ...process.env, EFFORT_METER_DB: dbPath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (active) active.add(child);

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout = appendCapped(stdout, chunk); });
    child.stderr.on('data', (chunk) => { stderr = appendCapped(stderr, chunk); });

    let timedOut = false;
    let killHardTimer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch { /* процесс уже мёртв */ }
      killHardTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* процесс уже мёртв */ }
      }, 5000);
    }, Math.max(1, timeoutSec) * 1000);

    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killHardTimer) clearTimeout(killHardTimer);
      if (active) active.delete(child);
      resolve(result);
    };

    child.on('error', (err) => {
      settle({ sessionIds: [], exitCode: null, status: 'failed', startedAt, finishedAt: Date.now(), error: err.message });
    });

    child.on('close', (code, signal) => {
      const finishedAt = Date.now();
      const exitCode = typeof code === 'number' ? code : null;

      let jsonSessionId = null;
      for (const line of String(stdout).split('\n')) {
        const t = line.trim();
        if (!t.startsWith('{')) continue;
        const obj = jparse(t, null);
        if (obj && (obj.sessionID || obj.sessionId || obj.session_id)) {
          jsonSessionId = obj.sessionID || obj.sessionId || obj.session_id;
          break;
        }
      }

      let sessionIds = [];
      try {
        const db = openReadOnly(dbPath);
        try { sessionIds = collectSessionsInDir(db, cwd, startedAt); } finally { db.close(); }
      } catch { /* источник недоступен — оставим пусто */ }
      if (jsonSessionId && !sessionIds.includes(jsonSessionId)) sessionIds.push(jsonSessionId);

      let status;
      if (signal === 'SIGINT' || exitCode === 130) status = 'cancelled';
      else if (timedOut) status = 'failed';
      else if (exitCode === 0) status = sessionIds.length ? 'ok' : 'incomplete';
      else status = 'failed';

      const stderrTail = String(stderr).trim().split('\n').filter(Boolean).slice(-1)[0] || null;
      const error = timedOut ? `таймаут ${timeoutSec}с` : (exitCode !== 0 && exitCode !== null ? (stderrTail || `код ${exitCode}`) : null);
      settle({ sessionIds, exitCode, status, startedAt, finishedAt, error });
    });
  });
}

// Харнесс: прогнать одну задачу по моделям и записать манифест.
// Прогоны исполняются пулом воркеров: не более `concurrency` одновременно
// (по умолчанию — число моделей; ограничивают --concurrency или frontmatter).
// Условия прогона от параллельности не зависят: свой чистый worktree от того же ref,
// свои сессии, свой таймаут. SIGINT отменяет активные прогоны и не запускает новые.
async function runControlled(opts, deps = {}) {
  const task = readTaskFile(opts.task);
  const models = (opts.models && opts.models.length ? opts.models : task.models) || [];
  if (!models.length) throw new Error('Не заданы модели: --models/--model или frontmatter models');
  const opencode = deps.resolveOpencode ? deps.resolveOpencode(opts.opencode) : resolveOpencode(opts.opencode);
  const repo = path.resolve(opts.repo || task.repo || opts.project || process.cwd());
  const ref = opts.ref || task.ref || 'HEAD';
  const timeoutSec = opts.timeout ?? task.timeoutSec ?? DEFAULT_RUN_TIMEOUT_SEC;
  const commit = deps.resolveGitRef ? deps.resolveGitRef(repo, ref) : resolveGitRef(repo, ref);
  const controlsDir = path.resolve(opts.controlsDir || 'reports/controlled');
  const manifestFile = path.join(controlsDir, `${task.name}.json`);
  const existing = loadManifest(manifestFile);
  if (existing && existing.task && existing.task.sha256 && existing.task.sha256 !== task.sha256) {
    throw new Error(`текст задачи изменился (sha256 ${existing.task.sha256.slice(0, 12)} → ${task.sha256.slice(0, 12)}); ` +
      `задайте новое имя задачи или очистите ${manifestFile}`);
  }
  // Прогоны одной задачи должны быть на одном коммите: иначе отчёт сравнивает модели
  // на разных версиях кода. Для манифестов без `commit` коммит доказать нельзя — тогда
  // сравниваем строку ref (консервативно).
  if (existing && Array.isArray(existing.runs) && existing.runs.length) {
    const prev = existing.task || {};
    const movedCommit = prev.commit && prev.commit !== commit;
    const movedRef = !prev.commit && prev.ref && prev.ref !== ref;
    if (movedCommit || movedRef) {
      throw new Error(`ref задачи изменился (${prev.ref}@${String(prev.commit || '?').slice(0, 12)} → ${ref}@${commit.slice(0, 12)}); ` +
        `прогоны на разных коммитах нельзя сравнивать; задайте новое имя задачи или очистите ${manifestFile}`);
    }
  }
  const manifest = existing || { version: 1, task: {}, runs: [] };
  manifest.task = { name: task.name, file: task.file, sha256: task.sha256, ref, repo, commit };

  // По умолчанию параллельность равна числу моделей: все прогоны стартуют сразу.
  // Флаг и frontmatter ограничивают пул; снизу — 1, сверху — число моделей.
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? task.concurrency ?? models.length, models.length));
  const queue = models.map((model, index) => ({ model, index }));
  const active = new Set();
  let interrupted = false;
  const onSigint = () => {
    interrupted = true;
    for (const child of active) { try { child.kill('SIGINT'); } catch { /* уже мёртв */ } }
  };
  process.on('SIGINT', onSigint);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    const runOne = async ({ model, index }) => {
      const runId = `${stamp}-${String(index).padStart(2, '0')}-${slugify(model)}`;
      const wsDir = path.join(controlsDir, 'worktrees', task.name, runId);
      const startedAt = Date.now();
      const run = { id: runId, model, status: 'incomplete', sessionIds: [], exitCode: null, workspace: wsDir, startedAt, finishedAt: startedAt, error: null };
      try {
        createWorkspace(repo, commit, wsDir);
        if (interrupted) {
          // Отмена пришла до старта OpenCode: прогон не запускаем.
          run.status = 'cancelled';
          run.error = 'отменено до старта';
          run.finishedAt = Date.now();
        } else {
          const res = await runModel({
            opencode, model, taskText: task.text,
            title: `[effort-meter:${task.name}] ${model}`,
            cwd: wsDir, timeoutSec, dbPath: opts.db, startedAt, active,
          });
          Object.assign(run, res, { id: runId, model, workspace: wsDir });
        }
      } catch (err) {
        run.status = 'failed';
        run.error = err.message;
        run.finishedAt = Date.now();
      } finally {
        if (!opts.keepWorkspaces) removeWorkspace(repo, wsDir);
      }
      manifest.runs.push(run);
      saveManifest(manifestFile, manifest);
      process.stderr.write(`[${model}] ${run.status} · сессий: ${run.sessionIds.length}${run.error ? ` · ${run.error}` : ''}\n`);
    };
    const workers = Array.from({ length: concurrency }, () => (async () => {
      while (queue.length > 0 && !interrupted) {
        await runOne(queue.shift());
      }
    })());
    await Promise.all(workers);
  } finally {
    process.off('SIGINT', onSigint);
  }
  saveManifest(manifestFile, manifest);
  const summary = `манифест: ${manifestFile}\nзадача: ${task.name} · ref ${commit.slice(0, 12)} · прогонов: ${manifest.runs.length}`;
  if (opts.stdout) process.stdout.write(summary + '\n');
  process.stderr.write(summary + '\n');
  return interrupted ? 130 : 0;
}

// ---------------------------------------------------------------------------
// Контролируемый отчёт: сравнение моделей на одной задаче
// ---------------------------------------------------------------------------

function emptyTokens() { return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }; }
function emptyBuckets() { return Object.fromEntries(BUCKETS.map((b) => [b, 0])); }
function addTokens(a, b) {
  a.input += num(b?.input); a.output += num(b?.output); a.reasoning += num(b?.reasoning);
  a.cacheRead += num(b?.cacheRead); a.cacheWrite += num(b?.cacheWrite);
}
function emptyAcc() {
  return {
    sessionCount: 0, steps: 0, toolCalls: 0, failed: 0, unfinished: 0,
    generationMs: 0, idleSkipped: 0, tokens: emptyTokens(), buckets: emptyBuckets(), names: new Map(),
  };
}
function sumInto(acc, s) {
  acc.sessionCount += 1;
  acc.steps += s.steps; acc.toolCalls += s.toolCalls; acc.failed += s.failed; acc.unfinished += s.unfinished;
  acc.generationMs += s.generationMs; acc.idleSkipped += s.idleSkipped;
  addTokens(acc.tokens, s.tokens);
  for (const b of BUCKETS) acc.buckets[b] += (s.buckets?.[b] || 0);
  for (const [n, c] of (s.names || [])) acc.names.set(n, (acc.names.get(n) || 0) + c);
}

function buildControlledReport(db, manifest, opts, manifestFile) {
  const runsMeta = Array.isArray(manifest.runs) ? manifest.runs : [];

  // Разворачиваем корневые сессии прогонов в поддерево по parent_id,
  // чтобы субагенты всегда попадали в агрегат, даже если в манифесте только корни.
  const childrenByParent = new Map();
  if (hasColumn(db, 'session_v2', 'parent_id')) {
    for (const row of db.prepare('SELECT id, parent_id FROM session_v2').all()) {
      if (!row.parent_id) continue;
      if (!childrenByParent.has(row.parent_id)) childrenByParent.set(row.parent_id, []);
      childrenByParent.get(row.parent_id).push(row.id);
    }
  }
  const expand = (ids) => {
    const out = new Set(ids);
    const stack = [...ids];
    while (stack.length) {
      const id = stack.pop();
      for (const child of childrenByParent.get(id) || []) {
        if (!out.has(child)) { out.add(child); stack.push(child); }
      }
    }
    return out;
  };
  const expandedByRun = new Map(runsMeta.map((r) => [r.id, expand(r.sessionIds || [])]));
  const allIds = [...new Set([...expandedByRun.values()].flatMap((s) => [...s]))];

  let base = null;
  if (allIds.length) {
    base = aggregate(db, {
      name: manifest.task.name, worktree: manifest.task.file, ids: [], sessionIds: allIds, viaFallback: false,
    }, { ...opts, basis: 'controlled', internal: true });
  }
  const detail = (base && base.sessionsDetail) || [];
  const statById = new Map(detail.map((s) => [s.id, s]));

  const runs = runsMeta
    .slice()
    .sort((a, b) => String(a.model).localeCompare(String(b.model)) || (a.startedAt - b.startedAt) || String(a.id).localeCompare(String(b.id)))
    .map((run) => {
      const acc = emptyAcc();
      for (const sid of expandedByRun.get(run.id) || []) { const s = statById.get(sid); if (s) sumInto(acc, s); }
      const valid = (run.status === 'ok' || run.status === 'failed') && acc.sessionCount > 0;
      return {
        id: run.id, model: run.model, status: run.status, exitCode: run.exitCode,
        workspace: run.workspace, startedAt: run.startedAt, finishedAt: run.finishedAt, error: run.error ?? null,
        sessionIds: run.sessionIds || [], sessionCount: acc.sessionCount,
        steps: acc.steps, toolCalls: acc.toolCalls, failed: acc.failed, unfinished: acc.unfinished,
        generationMs: acc.generationMs, idleSkipped: acc.idleSkipped, tokens: acc.tokens,
        actions: acc.toolCalls + acc.steps, valid,
        buckets: acc.buckets, names: [...acc.names.entries()].sort((a, b) => b[1] - a[1]),
      };
    });

  const byModel = new Map();
  for (const run of runs) {
    if (!byModel.has(run.model)) byModel.set(run.model, { key: run.model, runIds: [], actions: [], steps: 0, toolCalls: 0, failed: 0, unfinished: 0, generationMs: 0, idleSkipped: 0, tokens: emptyTokens(), buckets: emptyBuckets(), names: new Map() });
    const m = byModel.get(run.model);
    m.runIds.push(run.id);
    if (!run.valid) continue;
    m.actions.push(run.actions);
    m.steps += run.steps; m.toolCalls += run.toolCalls; m.failed += run.failed; m.unfinished += run.unfinished;
    m.generationMs += run.generationMs; m.idleSkipped += run.idleSkipped;
    addTokens(m.tokens, run.tokens);
    for (const b of BUCKETS) m.buckets[b] += run.buckets[b];
    for (const [n, c] of run.names) m.names.set(n, (m.names.get(n) || 0) + c);
  }

  const effortK = Number.isFinite(opts.effortK) && opts.effortK > 0 ? opts.effortK : 42;
  const models = [...byModel.values()].map((m) => {
    const actions = m.actions.slice().sort((a, b) => a - b);
    const med = Math.round(quantile(actions, 0.5));
    const idx = effortIndex(med, effortK);
    return {
      key: m.key, runIds: m.runIds, runCount: m.runIds.length, validRunCount: actions.length,
      noData: actions.length === 0, actions, medActions: med, p90Actions: Math.round(quantile(actions, 0.9)),
      effortIndex: idx,
      steps: m.steps, toolCalls: m.toolCalls, failed: m.failed, unfinished: m.unfinished,
      generationMs: m.generationMs, idleSkipped: m.idleSkipped, tokens: m.tokens,
      tools: { total: m.toolCalls, failed: m.failed, unfinished: m.unfinished, buckets: m.buckets, names: [...m.names.entries()].sort((a, b) => b[1] - a[1]) },
    };
  });
  const modelsByEffort = models.slice().sort((a, b) => b.effortIndex - a.effortIndex || b.toolCalls - a.toolCalls || a.key.localeCompare(b.key));
  assignBands(modelsByEffort);

  const validRuns = runs.filter((r) => r.valid);
  const allActions = validRuns.map((r) => r.actions).sort((a, b) => a - b);
  const totals = {
    runs: runs.length,
    ok: runs.filter((r) => r.status === 'ok').length,
    failed: runs.filter((r) => r.status === 'failed').length,
    incomplete: runs.filter((r) => r.status === 'incomplete').length,
    cancelled: runs.filter((r) => r.status === 'cancelled').length,
    sessions: runs.reduce((n, r) => n + r.sessionCount, 0),
    steps: runs.reduce((n, r) => n + r.steps, 0),
    toolCalls: runs.reduce((n, r) => n + r.toolCalls, 0),
    failedCalls: runs.reduce((n, r) => n + r.failed, 0),
    generationMs: runs.reduce((n, r) => n + r.generationMs, 0),
    idleSkipped: runs.reduce((n, r) => n + r.idleSkipped, 0),
    tokens: runs.reduce((acc, r) => { addTokens(acc, r.tokens); return acc; }, emptyTokens()),
  };

  return {
    basis: 'controlled',
    task: { name: manifest.task.name, file: manifest.task.file, sha256: manifest.task.sha256, ref: manifest.task.ref },
    source: base ? base.source : { db: opts.db, digest: fileDigest(opts.db), readOnly: true, partial: false },
    window: base ? base.window : { since: null, until: null, first: null, last: null },
    spanCapMinutes: opts.spanCap ?? 10,
    effort: {
      unit: 'действия на прогон (вызовы инструментов + шаги)',
      referenceK: effortK,
      runsInScope: allActions.length,
      medianActions: Math.round(quantile(allActions, 0.5)),
      p90Actions: Math.round(quantile(allActions, 0.9)),
    },
    totals,
    runs,
    models,
    modelsByEffort,
    manifestFile,
    controlsDir: path.resolve(opts.controlsDir || 'reports/controlled'),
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
  if (project.all) {
    L.push(`- Область: все проекты (\`--scope ${project.scope}\`)`);
  } else {
    L.push(`- Проект: \`${project.worktree}\``);
  }
  L.push(`- Сессии: ${totals.sessions} (родительских: ${totals.parents}, субагентских: ${totals.subagents})`);
  if (project.all) {
    L.push(`- Период: ${scopePeriodLabel(r)}`);
    L.push(`- Данные: ${fmtDate(r.window.first)} → ${fmtDate(r.window.last)}`);
  } else {
    L.push(`- Окно: ${fmtDate(r.window.first)} → ${fmtDate(r.window.last)}`);
  }
  L.push(`- Источник: \`${r.source.db}\` (открыта только на чтение) · отпечаток \`${r.source.digest}\``);
  if (r.source.partial) L.push('- Часть полей источника отсутствовала: значения показаны как `0`/`н/д`, отчёт построен на частичных данных.');
  L.push('');

  if (totals.steps === 0) {
    L.push('_Для этого проекта/окна не найдено активности ассистента._');
    return L.join('\n') + '\n';
  }

  L.push('## Effort Index — итог');
  L.push('');
  L.push(`Одно число на модель: **${r.effort.unit}**, шкала \`100·a/(a+${r.effort.referenceK})\`, уровни — квартили позиции в отчёте (${BAND_LIST}), рядом — перцентиль.`);
  L.push(`В выборке: **${fmtInt(r.effort.tasksInScope)}** задач · медиана **${fmtInt(r.effort.medianActions)}** действий на задачу · p90 **${fmtInt(r.effort.p90Actions)}**.`);
  L.push('');
  L.push('| модель | Effort | | уровень | задач | медиана действий/задача | p90 | медиана токенов/задача | | ошибки % |');
  L.push('|---|---:|:--|:--|---:|---:|---:|---:|---:|---:|');
  const maxMedTokens = Math.max(0, ...r.modelsByEffort.map((m) => m.medTokens || 0));
  for (const m of r.modelsByEffort) {
    const thin = m.taskCount > 0 && m.taskCount < 3 ? '*' : '';
    const tokBar = bar(maxMedTokens > 0 ? (100 * m.medTokens) / maxMedTokens : 0);
    L.push(`| \`${m.key}\`${thin} | **${m.effortIndex}** | \`${bar(m.effortIndex)}\` | ${bandCell(m)} | ` +
      `${m.taskCount} | ${fmtInt(m.medActions)} | ${fmtInt(m.p90Actions)} | ${fmtInt(m.medTokens)} | \`${tokBar}\` | ${pct(m.tools.failed, m.tools.total).toFixed(1)}% |`);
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
  L.push('| модель | read | edit | grep | glob | shell | skill | прочее |');
  L.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const m of r.models) {
    const b = m.tools.buckets;
    L.push(`| \`${m.key}\` | ${b.read} | ${b.edit} | ${b.grep} | ${b.glob} | ${b.shell} | ${b.skill} | ${b.other} |`);
  }
  L.push('');

  L.push('## Скиллы');
  L.push('');
  if (!r.skills.length) {
    L.push('_За выбранную область нет загрузок скиллов._');
    L.push('');
  } else {
    L.push('| скилл | загрузок |');
    L.push('|---|---:|');
    for (const s of r.skills) L.push(`| \`${s.id}\` | ${fmtInt(s.calls)} |`);
    L.push('');
    L.push('Загрузки по моделям:');
    L.push('');
    L.push('| модель | скиллы |');
    L.push('|---|---|');
    for (const m of r.models) {
      const cell = m.skills.length ? m.skills.map((s) => `\`${s.id}\`×${s.calls}`).join(', ') : 'скиллы не загружались';
      L.push(`| \`${m.key}\` | ${cell} |`);
    }
    L.push('');
  }

  L.push('## Токены по инструментам');
  L.push('');
  if (!r.toolTokens.length) {
    L.push('_За выбранную область нет вызовов инструментов._');
    L.push('');
  } else {
    L.push('| инструмент | вызовов | вход | выход | reasoning | кэш чт/зап | токенов/вызов |');
    L.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const t of r.toolTokens) {
      L.push(`| \`${t.name}\` | ${fmtInt(t.calls)} | ${fmtInt(t.tokens.input)} | ${fmtInt(t.tokens.output)} | ` +
        `${fmtInt(t.tokens.reasoning)} | ${fmtInt(t.tokens.cacheRead)}/${fmtInt(t.tokens.cacheWrite)} | ${fmtInt(tokensPerCall(t))} |`);
    }
    L.push('');
    L.push('_Единица атрибуции — шаг (ответ ассистента): токены ответа засчитаны каждому инструменту в нём. При нескольких вызовах в одном ответе сумма по инструментам может превышать итог модели._');
    L.push('');
    L.push('Токены по инструментам в разрезе моделей (токенов/вызов):');
    L.push('');
    L.push('| модель | инструменты |');
    L.push('|---|---|');
    for (const m of r.models) {
      const cell = m.toolTokens.length
        ? m.toolTokens.slice(0, r.top).map((t) => `\`${t.name}\` — ${fmtInt(tokensPerCall(t))}`).join(', ')
        : 'нет вызовов';
      L.push(`| \`${m.key}\` | ${cell} |`);
    }
    L.push('');
  }

  L.push('## Деньги');
  L.push('');
  if (!r.cost.byTool.length) {
    L.push('_За выбранную область нет данных о стоимости._');
    L.push('');
  } else {
    L.push(`Итого по области: **${fmtMoney(r.cost.total)}** (USD).`);
    L.push('');
    L.push('| модель | потрачено |');
    L.push('|---|---:|');
    for (const m of r.models) L.push(`| \`${m.key}\` | ${fmtMoney(m.cost)} |`);
    L.push('');
    L.push('| инструмент | вызовов | на вызов | итог |');
    L.push('|---|---:|---:|---:|');
    for (const t of r.cost.byTool) {
      L.push(`| \`${t.name}\` | ${fmtInt(t.calls)} | ${fmtMoney(t.costPerCall)} | ${fmtMoney(t.cost)} |`);
    }
    L.push('');
    L.push('_Цена — модельная, по прайсу провайдера из OpenCode (локальные модели тоже с ценой); это не биллинг. Стоимость ответа приписана каждому инструменту ответа, поэтому сумма по инструментам может превышать итог модели._');
    L.push('');
  }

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
  L.push(`- **Effort Index** — \`100·a/(a+K)\` по **действиям на задачу**, где задача — это сессия-родитель с субагентами, а действия = вызовы инструментов + шаги. Кривая абсолютная (\`K = ${r.effort.referenceK}\` по умолчанию), поэтому число сравнимо между прогонами; \`--effort-k\` меняет середину шкалы. **Уровни** — квартили позиции модели в отчёте (Слабый / Умеренный / Тяжёлый / Очень тяжёлый); рядом — число перцентиля, например «Тяжёлый · топ 50 %».`);
  L.push('- **Время** — сумма длительностей ходов модели (`created → completed` по ответам ассистента), то есть время на выдачу ответа, а не календарный интервал сессии.');
  L.push(`- **Простои** — ходы длиннее ${r.spanCapMinutes} мин отбрасываются как простой (сон, зависшая локация); увеличьте через \`--span-cap\`.`);
  L.push('- **Ошибки** — вызовы инструментов со статусом `error`, доля от всех вызовов; `running` отдельно учитывается как «незавершённые».');
  L.push('- **Субагенты** — дочерние сессии входят в тот же проект; каждой модели засчитывается работа, которую она реально сделала.');
  L.push('- **Атрибуция задачи** — задача целиком засчитывается модели, сделавшей в ней больше всего шагов; работа остальных участников остаётся в суммах по моделям.');
  L.push('- **Code Mode** — вызовы `execute` разбираются на вложенные `toolCalls[]`; сама обёртка не считается.');
  L.push('- **Скиллы** — загрузки скиллов считаются по явным вызовам инструмента `skill` (id берётся из входа вызова); последующая работа скиллу не приписывается.');
  L.push('- **Схема** — вызовы инструментов берутся из `session_part` (OpenCode ≥2.4) и, для старых сессий, из `session_message.data.content[]` (≤2.3); читаются обе.');
  L.push('- **Токены** — вход / выход / reasoning (без кэша), плюс кэш чтение/запись отдельно. **Токены на задачу** в главной таблице — медиана `input+output+reasoning` по задачам модели; бар — доля от наибольшей медианы в отчёте (не абсолютная шкала).');
  L.push('- **Токены по инструментам** — токены и стоимость ответа приписываются **каждому** инструменту, вызванному в этом ответе (единица — шаг); параллельные вызовы не делятся, поэтому сумма по инструментам может превышать итог модели. Рейтинг — по токенам на вызов.');
  L.push('- **Деньги** — стоимость из уже посчитанного OpenCode значения `data.cost` (по прайсу провайдера; локальные модели тоже с ценой), в USD с двумя знаками. Это не биллинг, а модельная оценка; отдельного прайса инструмент не ведёт.');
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
.bar.band-neutral i{background:var(--muted)}
.pill{display:inline-block;font-size:12px;font-weight:600;border-radius:999px;padding:1px 9px}
.pill.light{background:#e4f6ee;color:var(--green)}
.pill.moderate{background:#e8f0fe;color:var(--blue)}
.pill.heavy{background:#fdeedd;color:var(--amber)}
.pill.veryheavy{background:#fdecea;color:var(--red)}
.pill.band-neutral{background:#eef2f7;color:var(--muted)}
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
  if (project.all) {
    H.push(`<div><dt>Область</dt><dd>все проекты (<code>--scope ${e(project.scope)}</code>)</dd></div>`);
  } else {
    H.push(`<div><dt>Проект</dt><dd><code>${e(project.worktree)}</code></dd></div>`);
  }
  H.push(`<div><dt>Сессии</dt><dd>${totals.sessions} (родительских: ${totals.parents}, субагентских: ${totals.subagents})</dd></div>`);
  if (project.all) {
    H.push(`<div><dt>Период</dt><dd>${e(scopePeriodLabel(r))}</dd></div>`);
    H.push(`<div><dt>Данные</dt><dd>${e(fmtDate(r.window.first))} → ${e(fmtDate(r.window.last))}</dd></div>`);
  } else {
    H.push(`<div><dt>Окно</dt><dd>${e(fmtDate(r.window.first))} → ${e(fmtDate(r.window.last))}</dd></div>`);
  }
  H.push(`<div><dt>Источник</dt><dd><code>${e(r.source.db)}</code> · отпечаток <code>${e(r.source.digest)}</code></dd></div>`);
  H.push('</dl></header>');
  if (r.source.partial) H.push('<p class="note">Часть полей источника отсутствовала: значения показаны как <code>0</code>/<code>н/д</code>, отчёт построен на частичных данных.</p>');

  if (totals.steps === 0) {
    H.push('<section><p class="muted">Для этого проекта/окна не найдено активности ассистента.</p></section></div></body></html>');
    return H.join('\n') + '\n';
  }

  // Effort Index
  H.push('<section><h2>Effort Index — итог</h2>');
  H.push(`<p>Одно число на модель: <strong>${e(r.effort.unit)}</strong>, шкала <code>100·a/(a+${r.effort.referenceK})</code>, уровни — квартили позиции в отчёте (${BAND_LIST}), рядом — перцентиль.</p>`);
  H.push(`<p class="muted">В выборке: <strong>${fmtInt(r.effort.tasksInScope)}</strong> задач · медиана <strong>${fmtInt(r.effort.medianActions)}</strong> действий на задачу · p90 <strong>${fmtInt(r.effort.p90Actions)}</strong>.</p>`);
  H.push('<div class="tablewrap"><table><thead><tr>');
  const maxMedTokens = Math.max(0, ...r.modelsByEffort.map((m) => m.medTokens || 0));
  for (const h of ['модель', 'Effort', 'шкала', 'уровень', 'задач', 'медиана действий/задача', 'p90', 'медиана токенов/задача', 'доля', 'ошибки %']) {
    H.push(`<th class="${['Effort', 'задач', 'медиана действий/задача', 'p90', 'медиана токенов/задача', 'ошибки %'].includes(h) ? 'num' : ''}">${h}</th>`);
  }
  H.push('</tr></thead><tbody>');
  for (const m of r.modelsByEffort) {
    const thin = m.taskCount > 0 && m.taskCount < 3 ? ' <span class="muted">*</span>' : '';
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code>${thin}</td>`);
    H.push(`<td class="num"><strong>${m.effortIndex}</strong></td>`);
    H.push(`<td>${bar(m.effortIndex, m.effortBand || 'band-neutral')}</td>`);
    H.push(`<td><span class="pill ${m.effortBand || 'band-neutral'}">${m.effortBand ? e(BAND_LABEL[m.effortBand]) : '—'} · топ ${m.effortPercentile} %</span></td>`);
    H.push(`<td class="num">${m.taskCount}</td>`);
    H.push(`<td class="num">${fmtInt(m.medActions)}</td>`);
    H.push(`<td class="num">${fmtInt(m.p90Actions)}</td>`);
    H.push(`<td class="num">${fmtInt(m.medTokens)}</td>`);
    H.push(`<td>${bar(maxMedTokens > 0 ? Math.round((100 * m.medTokens) / maxMedTokens) : 0, 'band-neutral')}</td>`);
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
  for (const h of ['модель', 'read', 'edit', 'grep', 'glob', 'shell', 'skill', 'прочее']) {
    H.push(`<th class="${h === 'модель' ? '' : 'num'}">${h}</th>`);
  }
  H.push('</tr></thead><tbody>');
  for (const m of r.models) {
    const b = m.tools.buckets;
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code></td>`);
    for (const k of ['read', 'edit', 'grep', 'glob', 'shell', 'skill', 'other']) H.push(`<td class="num">${b[k]}</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div></section>');

  // Скиллы
  H.push('<section><h2>Скиллы</h2>');
  if (!r.skills.length) {
    H.push('<p class="muted">За выбранную область нет загрузок скиллов.</p>');
  } else {
    H.push('<div class="tablewrap"><table><thead><tr><th>скилл</th><th class="num">загрузок</th></tr></thead><tbody>');
    for (const s of r.skills) H.push(`<tr><td><code>${e(s.id)}</code></td><td class="num">${fmtInt(s.calls)}</td></tr>`);
    H.push('</tbody></table></div>');
    H.push('<p class="muted">Загрузки по моделям:</p>');
    H.push('<div class="tablewrap"><table><thead><tr><th>модель</th><th>скиллы</th></tr></thead><tbody>');
    for (const m of r.models) {
      const cell = m.skills.length ? m.skills.map((s) => `<code>${e(s.id)}</code>×${s.calls}`).join(', ') : 'скиллы не загружались';
      H.push(`<tr><td><code>${e(m.key)}</code></td><td>${cell}</td></tr>`);
    }
    H.push('</tbody></table></div>');
  }
  H.push('</section>');

  // Токены по инструментам
  H.push('<section><h2>Токены по инструментам</h2>');
  if (!r.toolTokens.length) {
    H.push('<p class="muted">За выбранную область нет вызовов инструментов.</p>');
  } else {
    H.push('<div class="tablewrap"><table><thead><tr>');
    for (const h of ['инструмент', 'вызовов', 'вход', 'выход', 'reasoning', 'кэш чт/зап', 'токенов/вызов']) {
      H.push(`<th class="${h === 'инструмент' ? '' : 'num'}">${h}</th>`);
    }
    H.push('</tr></thead><tbody>');
    for (const t of r.toolTokens) {
      H.push('<tr>');
      H.push(`<td><code>${e(t.name)}</code></td>`);
      H.push(`<td class="num">${fmtInt(t.calls)}</td>`);
      H.push(`<td class="num">${fmtInt(t.tokens.input)}</td>`);
      H.push(`<td class="num">${fmtInt(t.tokens.output)}</td>`);
      H.push(`<td class="num">${fmtInt(t.tokens.reasoning)}</td>`);
      H.push(`<td class="num">${fmtInt(t.tokens.cacheRead)}/${fmtInt(t.tokens.cacheWrite)}</td>`);
      H.push(`<td class="num">${fmtInt(tokensPerCall(t))}</td>`);
      H.push('</tr>');
    }
    H.push('</tbody></table></div>');
    H.push('<p class="note">Единица атрибуции — шаг (ответ ассистента): токены ответа засчитаны каждому инструменту в нём. При нескольких вызовах в одном ответе сумма по инструментам может превышать итог модели.</p>');
    H.push('<p class="muted">Токены по инструментам в разрезе моделей (токенов/вызов):</p>');
    H.push('<div class="tablewrap"><table><thead><tr><th>модель</th><th>инструменты</th></tr></thead><tbody>');
    for (const m of r.models) {
      const cell = m.toolTokens.length
        ? m.toolTokens.slice(0, r.top).map((t) => `<code>${e(t.name)}</code> — ${fmtInt(tokensPerCall(t))}`).join(', ')
        : 'нет вызовов';
      H.push(`<tr><td><code>${e(m.key)}</code></td><td>${cell}</td></tr>`);
    }
    H.push('</tbody></table></div>');
  }
  H.push('</section>');

  // Деньги
  H.push('<section><h2>Деньги</h2>');
  if (!r.cost.byTool.length) {
    H.push('<p class="muted">За выбранную область нет данных о стоимости.</p>');
  } else {
    H.push(`<p>Итого по области: <strong>${fmtMoney(r.cost.total)}</strong> (USD).</p>`);
    H.push('<div class="tablewrap"><table><thead><tr><th>модель</th><th class="num">потрачено</th></tr></thead><tbody>');
    for (const m of r.models) H.push(`<tr><td><code>${e(m.key)}</code></td><td class="num">${fmtMoney(m.cost)}</td></tr>`);
    H.push('</tbody></table></div>');
    H.push('<div class="tablewrap"><table><thead><tr><th>инструмент</th><th class="num">вызовов</th><th class="num">на вызов</th><th class="num">итог</th></tr></thead><tbody>');
    for (const t of r.cost.byTool) {
      H.push(`<tr><td><code>${e(t.name)}</code></td><td class="num">${fmtInt(t.calls)}</td>` +
        `<td class="num">${fmtMoney(t.costPerCall)}</td><td class="num">${fmtMoney(t.cost)}</td></tr>`);
    }
    H.push('</tbody></table></div>');
    H.push('<p class="note">Цена — модельная, по прайсу провайдера из OpenCode (локальные модели тоже с ценой); это не биллинг. Стоимость ответа приписана каждому инструменту ответа, поэтому сумма по инструментам может превышать итог модели.</p>');
  }
  H.push('</section>');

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
    ['Effort Index', `\`100·a/(a+K)\` по <strong>действиям на задачу</strong>, где задача — это сессия-родитель с субагентами, а действия = вызовы инструментов + шаги. Кривая абсолютная (\`K = ${r.effort.referenceK}\` по умолчанию); \`--effort-k\` меняет середину шкалы. <strong>Уровни</strong> — квартили позиции модели в отчёте, рядом — число перцентиля.`],
    ['Время', 'сумма длительностей ходов модели (`created → completed` по ответам ассистента), то есть время на выдачу ответа, а не календарный интервал сессии.'],
    ['Простои', `ходы длиннее ${r.spanCapMinutes} мин отбрасываются как простой (сон, зависшая локация); увеличьте через \`--span-cap\`.`],
    ['Ошибки', 'вызовы инструментов со статусом `error`, доля от всех вызовов; `running` отдельно учитывается как «незавершённые».'],
    ['Субагенты', 'дочерние сессии входят в тот же проект; каждой модели засчитывается работа, которую она реально сделала.'],
    ['Атрибуция задачи', 'задача целиком засчитывается модели, сделавшей в ней больше всего шагов; работа остальных участников остаётся в суммах по моделям.'],
    ['Code Mode', 'вызовы `execute` разбираются на вложенные `toolCalls[]`; сама обёртка не считается.'],
    ['Скиллы', 'загрузки скиллов считаются по явным вызовам инструмента `skill` (id берётся из входа вызова); последующая работа скиллу не приписывается.'],
    ['Схема', 'вызовы инструментов берутся из `session_part` (OpenCode ≥2.4) и, для старых сессий, из `session_message.data.content[]` (≤2.3); читаются обе.'],
    ['Токены', 'вход / выход / reasoning (без кэша), плюс кэш чтение/запись отдельно. Токены на задачу в главной таблице — медиана `input+output+reasoning` по задачам модели; бар — доля от наибольшей медианы в отчёте (не абсолютная шкала).'],
    ['Токены по инструментам', 'токены и стоимость ответа приписываются <strong>каждому</strong> инструменту, вызванному в этом ответе (единица — шаг); параллельные вызовы не делятся, поэтому сумма по инструментам может превышать итог модели. Рейтинг — по токенам на вызов.'],
    ['Деньги', 'стоимость из уже посчитанного OpenCode значения `data.cost` (по прайсу провайдера; локальные модели тоже с ценой), в USD с двумя знаками. Это не биллинг, а модельная оценка; отдельного прайса инструмент не ведёт.'],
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

function renderControlledMarkdown(r) {
  const L = [];
  const { task, totals } = r;
  L.push(`# Effort Meter — контроль: ${task.name}`);
  L.push('');
  L.push('**Основа сравнения: контролируемая** — одна задача, прогнанная по моделям в одинаковых условиях (один ref, чистое рабочее пространство).');
  L.push('');
  L.push(`- Задача: \`${task.name}\` (${task.file}) · sha256 \`${String(task.sha256 || '').slice(0, 12)}\``);
  L.push(`- Ref: \`${task.ref}\``);
  L.push(`- Прогонов: ${totals.runs} (ok: ${totals.ok}, failed: ${totals.failed}, incomplete: ${totals.incomplete}, cancelled: ${totals.cancelled}) · моделей: ${r.models.length}`);
  L.push(`- Окно: ${fmtDate(r.window.first)} → ${fmtDate(r.window.last)}`);
  L.push(`- Источник: \`${r.source.db}\` (открыта только на чтение) · отпечаток \`${r.source.digest}\``);
  L.push(`- Манифест: \`${r.manifestFile}\``);
  if (r.source.partial) L.push('- Часть полей источника отсутствовала: значения показаны как `0`/`н/д`.');
  L.push('');

  if (!r.models.length) {
    L.push('_Прогонов этой задачи нет: сначала запустите `effort-meter.mjs run --task <file> --models …`._');
    return L.join('\n') + '\n';
  }

  L.push('## Effort Index — сравнение на одной задаче');
  L.push('');
  L.push(`Одно число на модель: **${r.effort.unit}**, шкала \`100·a/(a+${r.effort.referenceK})\`, уровни — квартили позиции в отчёте (${BAND_LIST}), рядом — перцентиль.`);
  L.push(`Валидных прогонов: **${fmtInt(r.effort.runsInScope)}** · медиана **${fmtInt(r.effort.medianActions)}** действий на прогон · p90 **${fmtInt(r.effort.p90Actions)}**.`);
  L.push('');
  L.push('| модель | Effort | | уровень | прогонов | медиана действий/прогон | p90 | ошибки % |');
  L.push('|---|---:|:--|:--|---:|---:|---:|---:|');
  for (const m of r.modelsByEffort) {
    if (m.noData) {
      L.push(`| \`${m.key}\` | — | | _нет данных_ | 0 | — | — | — |`);
      continue;
    }
    const thin = m.validRunCount > 0 && m.validRunCount < 3 ? '*' : '';
    L.push(`| \`${m.key}\`${thin} | **${m.effortIndex}** | \`${bar(m.effortIndex)}\` | ${bandCell(m)} | ` +
      `${m.validRunCount} | ${fmtInt(m.medActions)} | ${fmtInt(m.p90Actions)} | ${pct(m.tools.failed, m.tools.total).toFixed(1)}% |`);
  }
  L.push('');
  L.push('_`*` — меньше 3 валидных прогонов: индекс ориентировочный. Модели без валидных прогонов помечены «нет данных»._');
  L.push('');

  L.push('## Прогоны');
  L.push('');
  L.push('| модель | статус | действий | шагов | вызовов | ошибок | время | токены | сессий |');
  L.push('|---|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const run of r.runs) {
    const tok = run.tokens.input + run.tokens.output + run.tokens.reasoning;
    L.push(`| \`${run.model}\` | ${run.status} | ${run.valid ? fmtInt(run.actions) : '—'} | ${fmtInt(run.steps)} | ` +
      `${fmtInt(run.toolCalls)} | ${fmtInt(run.failed)} | ${fmtDuration(run.generationMs)} | ${fmtInt(tok)} | ${run.sessionCount} |`);
  }
  L.push('');
  const bad = r.runs.filter((run) => run.status === 'failed' || run.status === 'incomplete' || run.status === 'cancelled');
  if (bad.length) {
    L.push('Неполные/провалившиеся прогоны:');
    for (const run of bad) L.push(`- \`${run.model}\` — ${run.status}${run.error ? `: ${run.error}` : ''}`);
    L.push('');
  }

  L.push('## Итого');
  L.push('');
  L.push(`По **${totals.runs}** прогонам: **${fmtInt(totals.steps)}** шагов · **${fmtInt(totals.toolCalls)}** вызовов ` +
    `(**${fmtInt(totals.failedCalls)}** с ошибкой, ${pct(totals.failedCalls, totals.toolCalls).toFixed(1)}%) · ` +
    `**${fmtDuration(totals.generationMs)}** чистого времени · ` +
    `**${fmtInt(totals.tokens.input + totals.tokens.output + totals.tokens.reasoning)}** токенов.`);
  L.push('');

  L.push('## Как читать цифры');
  L.push('');
  L.push('- **Основа** — цифры **контролируемые**: одна задача, один ref, чистый worktree на каждый прогон.');
  L.push(`- **Effort Index** — \`100·a/(a+K)\` по **действиям на прогон**, где действия = вызовы инструментов + шаги, включая субагентов прогона. \`K = ${r.effort.referenceK}\` по умолчанию; **уровни** — квартили позиции модели в отчёте (Слабый / Умеренный / Тяжёлый / Очень тяжёлый), рядом — число перцентиля.`);
  L.push('- **Прогон** — однократное исполнение задачи одной моделью; повторные прогоны одной модели агрегируются (медиана действий, суммы).');
  L.push('- **Провалы** — `failed`/`incomplete`/`cancelled` прогоны перечислены и не подменяют валидные; модель без валидных прогонов — «нет данных».');
  L.push('- **Время** — активные интервалы ответов модели; ходы длиннее `--span-cap` отбрасываются как простой.');
  L.push('- **Code Mode** — вызовы `execute` разложены на вложенные инструменты.');
  L.push('- **Только чтение** — при построении отчёта база открывается `readOnly` + `query_only`; сессии прогонов создаёт сам OpenCode.');
  L.push('- **Оговорка** — контролируемый базис сравнивает модели на *одной* задаче; он не заменяет наблюдательный отчёт по реальным сессиям.');
  L.push('');

  L.push('## Как выбрать модель');
  L.push('');
  const withData = r.models.filter((m) => !m.noData);
  if (withData.length) {
    const lightest = withData.reduce((a, b) => (a.medActions <= b.medActions ? a : b));
    const leanest = withData.reduce((a, b) => {
      const ta = a.steps > 0 ? (a.tokens.input + a.tokens.output + a.tokens.reasoning) / a.steps : Infinity;
      const tb = b.steps > 0 ? (b.tokens.input + b.tokens.output + b.tokens.reasoning) / b.steps : Infinity;
      return ta <= tb ? a : b;
    });
    const steadiest = withData.reduce((a, b) => (pct(a.tools.failed, a.tools.total) <= pct(b.tools.failed, b.tools.total) ? a : b));
    L.push(`- Меньше действий на прогон: \`${lightest.key}\` (медиана ${fmtInt(lightest.medActions)}).`);
    L.push(`- Меньше токенов на шаг: \`${leanest.key}\`.`);
    L.push(`- Наибольшая надёжность: \`${steadiest.key}\` (${pct(steadiest.tools.failed, steadiest.tools.total).toFixed(1)}% ошибок).`);
    L.push('');
    L.push('_Выбор — за вашим приоритетом; для одного прогона индекс ориентировочный, добавьте повторы._');
  } else {
    L.push('_Нет валидных прогонов для выбора модели._');
  }
  L.push('');
  return L.join('\n');
}

function renderControlledHtml(r) {
  const e = escapeHtml;
  const { task, totals } = r;
  const title = `контроль: ${task.name}`;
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
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;background:#eef2f7;padding:1px 5px;border-radius:4px}
.hero{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:22px 24px}
.badge{display:inline-block;font-size:12px;font-weight:600;background:#fdeedd;color:var(--amber);border-radius:999px;padding:2px 10px;vertical-align:2px}
dl.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px 24px;margin:0}
dt{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
dd{margin:0;overflow-wrap:anywhere}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:6px 24px 20px;margin-top:20px}
table{width:100%;border-collapse:collapse;margin:10px 0;font-size:13.5px}
th,td{padding:7px 9px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted);font-weight:600}
.num{text-align:right;font-variant-numeric:tabular-nums}
.tablewrap{overflow-x:auto}
.bar{display:inline-block;width:120px;height:10px;background:#e9edf2;border-radius:5px;overflow:hidden;vertical-align:middle}
.bar i{display:block;height:100%;background:var(--blue)}
.bar.light i{background:var(--green)}.bar.moderate i{background:var(--blue)}.bar.heavy i{background:var(--amber)}.bar.veryheavy i{background:var(--red)}.bar.band-neutral i{background:var(--muted)}
.pill{display:inline-block;font-size:12px;font-weight:600;border-radius:999px;padding:1px 9px}
.pill.light{background:#e4f6ee;color:var(--green)}.pill.moderate{background:#e8f0fe;color:var(--blue)}.pill.heavy{background:#fdeedd;color:var(--amber)}.pill.veryheavy{background:#fdecea;color:var(--red)}.pill.band-neutral{background:#eef2f7;color:var(--muted)}
.note,.muted{color:var(--muted);font-size:13px}
ul.notes{margin:6px 0;padding-left:20px}
ul.notes li{margin:5px 0}
footer{color:var(--muted);font-size:12px;margin-top:26px;text-align:center}
`);
  H.push('</style></head><body><div class="wrap">');
  H.push('<header class="hero">');
  H.push(`<h1>Effort Meter — ${e(title)}</h1>`);
  H.push('<p><span class="badge">контролируемая</span> Одна задача, один ref, чистое рабочее пространство на прогон.</p>');
  H.push('<dl class="meta">');
  H.push(`<div><dt>Задача</dt><dd><code>${e(task.name)}</code> · sha256 <code>${e(String(task.sha256 || '').slice(0, 12))}</code></dd></div>`);
  H.push(`<div><dt>Ref</dt><dd><code>${e(task.ref)}</code></dd></div>`);
  H.push(`<div><dt>Прогонов</dt><dd>${totals.runs} (ok ${totals.ok}, failed ${totals.failed}, incomplete ${totals.incomplete}, cancelled ${totals.cancelled})</dd></div>`);
  H.push(`<div><dt>Окно</dt><dd>${e(fmtDate(r.window.first))} → ${e(fmtDate(r.window.last))}</dd></div>`);
  H.push(`<div><dt>Источник</dt><dd><code>${e(r.source.db)}</code> · отпечаток <code>${e(r.source.digest)}</code></dd></div>`);
  H.push(`<div><dt>Манифест</dt><dd><code>${e(r.manifestFile)}</code></dd></div>`);
  H.push('</dl></header>');
  if (r.source.partial) H.push('<p class="note">Часть полей источника отсутствовала: значения показаны как 0/н/д.</p>');

  if (!r.models.length) {
    H.push('<section><p class="muted">Прогонов этой задачи нет: сначала запустите <code>run</code>.</p></section></div></body></html>');
    return H.join('\n') + '\n';
  }

  H.push('<section><h2>Effort Index — сравнение на одной задаче</h2>');
  H.push(`<p>Одно число на модель: <strong>${e(r.effort.unit)}</strong>, шкала <code>100·a/(a+${r.effort.referenceK})</code>, уровни — квартили позиции в отчёте (${BAND_LIST}), рядом — перцентиль.</p>`);
  H.push(`<p class="muted">Валидных прогонов: <strong>${fmtInt(r.effort.runsInScope)}</strong> · медиана <strong>${fmtInt(r.effort.medianActions)}</strong> · p90 <strong>${fmtInt(r.effort.p90Actions)}</strong>.</p>`);
  H.push('<div class="tablewrap"><table><thead><tr><th>модель</th><th class="num">Effort</th><th>шкала</th><th>уровень</th><th class="num">прогонов</th><th class="num">медиана действий/прогон</th><th class="num">p90</th><th class="num">ошибки %</th></tr></thead><tbody>');
  for (const m of r.modelsByEffort) {
    if (m.noData) {
      H.push(`<tr><td><code>${e(m.key)}</code></td><td class="num">—</td><td></td><td><span class="muted">нет данных</span></td><td class="num">0</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`);
      continue;
    }
    const thin = m.validRunCount > 0 && m.validRunCount < 3 ? ' <span class="muted">*</span>' : '';
    H.push('<tr>');
    H.push(`<td><code>${e(m.key)}</code>${thin}</td>`);
    H.push(`<td class="num"><strong>${m.effortIndex}</strong></td>`);
    H.push(`<td><span class="bar ${m.effortBand || 'band-neutral'}"><i style="width:${Math.max(0, Math.min(100, m.effortIndex))}%"></i></span></td>`);
    H.push(`<td><span class="pill ${m.effortBand || 'band-neutral'}">${m.effortBand ? e(BAND_LABEL[m.effortBand]) : '—'} · топ ${m.effortPercentile} %</span></td>`);
    H.push(`<td class="num">${m.validRunCount}</td>`);
    H.push(`<td class="num">${fmtInt(m.medActions)}</td>`);
    H.push(`<td class="num">${fmtInt(m.p90Actions)}</td>`);
    H.push(`<td class="num">${pct(m.tools.failed, m.tools.total).toFixed(1)}%</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div>');
  H.push('<p class="note"><span class="muted">* меньше 3 валидных прогонов: ориентировочно.</span></p></section>');

  H.push('<section><h2>Прогоны</h2><div class="tablewrap"><table><thead><tr><th>модель</th><th>статус</th><th class="num">действий</th><th class="num">шагов</th><th class="num">вызовов</th><th class="num">ошибок</th><th class="num">время</th><th class="num">токены</th><th class="num">сессий</th></tr></thead><tbody>');
  for (const run of r.runs) {
    const tok = run.tokens.input + run.tokens.output + run.tokens.reasoning;
    H.push('<tr>');
    H.push(`<td><code>${e(run.model)}</code></td><td>${e(run.status)}</td>`);
    H.push(`<td class="num">${run.valid ? fmtInt(run.actions) : '—'}</td>`);
    H.push(`<td class="num">${fmtInt(run.steps)}</td>`);
    H.push(`<td class="num">${fmtInt(run.toolCalls)}</td>`);
    H.push(`<td class="num">${fmtInt(run.failed)}</td>`);
    H.push(`<td class="num">${fmtDuration(run.generationMs)}</td>`);
    H.push(`<td class="num">${fmtInt(tok)}</td>`);
    H.push(`<td class="num">${run.sessionCount}</td>`);
    H.push('</tr>');
  }
  H.push('</tbody></table></div></section>');

  H.push('<section><h2>Итого</h2>');
  H.push(`<p>По <strong>${totals.runs}</strong> прогонам: <strong>${fmtInt(totals.steps)}</strong> шагов · <strong>${fmtInt(totals.toolCalls)}</strong> вызовов (<strong>${fmtInt(totals.failedCalls)}</strong> с ошибкой, ${pct(totals.failedCalls, totals.toolCalls).toFixed(1)}%) · <strong>${fmtDuration(totals.generationMs)}</strong> времени · <strong>${fmtInt(totals.tokens.input + totals.tokens.output + totals.tokens.reasoning)}</strong> токенов.</p>`);
  H.push('</section>');

  H.push('<section><h2>Как читать цифры</h2><ul class="notes">');
  const notes = [
    ['Основа', 'цифры <em>контролируемые</em>: одна задача, один ref, чистый worktree на прогон.'],
    ['Effort Index', `по <strong>действиям на прогон</strong> (вызовы + шаги, включая субагентов). \`K = ${r.effort.referenceK}\` по умолчанию; уровни — квартили позиции модели в отчёте, рядом — число перцентиля.`],
    ['Прогон', 'однократное исполнение задачи одной моделью; повторы агрегируются.'],
    ['Провалы', 'failed/incomplete/cancelled перечислены; модель без валидных прогонов — «нет данных».'],
    ['Только чтение', 'при отчёте база открывается readOnly + query_only; сессии создаёт OpenCode.'],
  ];
  for (const [k, v] of notes) H.push(`<li><strong>${e(k)}</strong> — ${v}</li>`);
  H.push('</ul></section>');

  H.push(`<footer>Effort Meter · контролируемый отчёт · источник <code>${e(r.source.db)}</code></footer>`);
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

  if (opts.mode === 'run') {
    runControlled(opts).then(
      (code) => process.exit(code),
      (err) => { console.error(`ошибка: ${err.message}`); process.exit(2); },
    );
    return;
  }

  try {
    if (opts.since != null && opts.until != null && opts.since > opts.until) {
      console.error('предупреждение: --since позже --until — выборка будет пустой');
    }

    if (opts.basis === 'controlled') {
      const manifestFile = resolveManifestFile(opts);
      const manifest = loadManifest(manifestFile);
      if (!manifest) {
        throw new Error(`Манифест не найден: ${manifestFile}. Сначала запустите: effort-meter.mjs run --task <file> --models …`);
      }
      const digestBefore = fileDigest(opts.db);
      const db = openReadOnly(opts.db);
      let result;
      try { result = buildControlledReport(db, manifest, opts, manifestFile); }
      finally { db.close(); }
      const digestAfter = fileDigest(opts.db);
      result.source.digestBefore = digestBefore;
      result.source.digestAfter = digestAfter;
      result.source.unchanged = digestBefore === digestAfter;

      const stamp = new Date().toISOString().slice(0, 10);
      const ext = opts.format === 'json' ? 'json' : opts.format === 'html' ? 'html' : 'md';
      const outPath = opts.out || path.join('reports', `${slugify('control-' + result.task.name)}-${stamp}.${ext}`);
      const body = opts.format === 'json'
        ? JSON.stringify(result, null, 2) + '\n'
        : opts.format === 'html' ? renderControlledHtml(result) : renderControlledMarkdown(result);
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(outPath, body);
      if (opts.stdout) process.stdout.write(body);

      const { totals } = result;
      console.error(
        `отчёт: ${outPath}\n` +
        `основа: контролируемая · задача: ${result.task.name} · ref: ${String(result.task.ref).slice(0, 12)}\n` +
        `моделей: ${result.models.length} · прогонов: ${totals.runs} (ok ${totals.ok}, failed ${totals.failed}, incomplete ${totals.incomplete}, cancelled ${totals.cancelled})\n` +
        `отпечаток БД: ${digestBefore} → ${digestAfter} (${result.source.unchanged ? 'без изменений' : 'изменена другими процессами'})`,
      );
      return;
    }

    const digestBefore = fileDigest(opts.db);
    const db = openReadOnly(opts.db);
    let result;
    try {
      const scopeResult = resolveScope(db, opts);
      opts.since = scopeResult.since;
      opts.until = scopeResult.until;
      const { project } = scopeResult;
      const resolvedVia = project.all
        ? 'область (все проекты)'
        : project.viaFallback ? 'каталог (нет строки проекта)' : 'строка проекта';
      result = aggregate(db, { ...project, resolvedVia }, opts);
    } finally {
      db.close();
    }
    const digestAfter = fileDigest(opts.db);
    result.source.digestBefore = digestBefore;
    result.source.digestAfter = digestAfter;
    result.source.unchanged = digestBefore === digestAfter;

    const stamp = new Date().toISOString().slice(0, 10);
    const ext = opts.format === 'json' ? 'json' : opts.format === 'html' ? 'html' : 'md';
    const fileBase = result.project.all
      ? result.project.scope
      : (result.project.name || path.basename(result.project.worktree));
    const outPath = opts.out || path.join('reports', `${slugify(fileBase)}-${stamp}.${ext}`);

    const body = opts.format === 'json'
      ? JSON.stringify(result, null, 2) + '\n'
      : opts.format === 'html' ? renderHtml(result) : renderMarkdown(result);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, body);

    if (opts.stdout) process.stdout.write(body);

    const { totals } = result;
    const areaLine = result.project.all
      ? `область: все проекты (--scope ${result.project.scope})\n`
      : `проект: ${result.project.worktree}\n`;
    console.error(
      `отчёт: ${outPath}\n` +
      areaLine +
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
  assignBands,
  bandFromPercentile,
  fmtDuration,
  fmtInt,
  fmtDate,
  slugify,
  openReadOnly,
  hasTable,
  hasColumn,
  fileDigest,
  resolveProject,
  startOfLocalDay,
  scopeWindow,
  allProjectsScope,
  resolveScope,
  scopePeriodLabel,
  fmtLocal,
  aggregate,
  renderMarkdown,
  renderHtml,
  parseFrontmatter,
  readTaskFile,
  resolveOpencode,
  resolveGitRef,
  createWorkspace,
  removeWorkspace,
  loadManifest,
  saveManifest,
  resolveManifestFile,
  DEFAULT_RUN_TIMEOUT_SEC,
  runControlled,
  buildControlledReport,
  renderControlledMarkdown,
  renderControlledHtml,
  main,
  BUCKETS,
};
