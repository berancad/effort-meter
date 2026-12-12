// tests/helpers/fake-opencode.mjs
// Заглушка OpenCode CLI для офлайн-тестов харнесса контролируемых прогонов.
//
// Повторяет минимальный контракт `opencode run`:
//   node fake-opencode.mjs run --model <provider/id[#variant]> --title <t> --auto --format json <текст задания>
// с cwd = рабочее пространство прогона.
//
// Пишет синтетическую сессию в SQLite (путь из EFFORT_METER_DB или
// EFFORT_METER_FAKE_DB) и печатает JSON-строку с id сессии.
//
// Управление поведением (env):
//   EFFORT_METER_FAKE_EXIT       — код возврата (по умолчанию 0)
//   EFFORT_METER_FAKE_NO_SESSION — если задано, сессия не создаётся (неполный прогон)
//   EFFORT_METER_FAKE_PLAN       — JSON-план: { "<model>": { steps, tools:[], failed, subagent? } }
//   EFFORT_METER_FAKE_DELAY_MS   — задержка прогона в миллисекундах (для тестов параллельности)

import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function argValue(args, names) {
  for (let i = 0; i < args.length; i++) {
    if (names.includes(args[i])) return args[i + 1];
  }
  return null;
}

// Блокирующая задержка без busy-wait: Atomics.wait на пустом буфере.
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function splitModel(model) {
  const [base] = String(model).split('#');
  const slash = base.indexOf('/');
  const provider = slash >= 0 ? base.slice(0, slash) : base;
  const id = slash >= 0 ? base.slice(slash + 1) : base;
  return { provider, id };
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'run') args.shift();
  const model = argValue(args, ['--model', '-m']) || process.env.EFFORT_METER_FAKE_MODEL || 'prov/default';
  const message = args.length ? args[args.length - 1] : '';
  const exitCode = Number.parseInt(process.env.EFFORT_METER_FAKE_EXIT ?? '0', 10);
  const delayMs = Number.parseInt(process.env.EFFORT_METER_FAKE_DELAY_MS ?? '0', 10);
  if (Number.isFinite(delayMs) && delayMs > 0) sleepSync(delayMs);
  const root = process.cwd();

  const dbPath = process.env.EFFORT_METER_DB || process.env.EFFORT_METER_FAKE_DB;
  const plan = JSON.parse(process.env.EFFORT_METER_FAKE_PLAN || '{}');
  const spec = plan[model] || { steps: 2, tools: ['read'] };

  let sessionId = null;
  if (dbPath && fs.existsSync(dbPath) && !process.env.EFFORT_METER_FAKE_NO_SESSION) {
    const db = new DatabaseSync(dbPath);
    try {
      // Параллельные прогоны пишут сессии одновременно — ждём освобождения записи.
      db.exec('PRAGMA busy_timeout = 5000');
      sessionId = writeSession(db, { root, model, message, spec });
    } finally {
      db.close();
    }
  }

  if (sessionId) {
    process.stdout.write(JSON.stringify({ type: 'session', sessionID: sessionId }) + '\n');
  }
  process.stdout.write(JSON.stringify({ type: 'result', model, text: '(stub)' }) + '\n');
  process.exit(Number.isFinite(exitCode) ? exitCode : 0);
}

function writeSession(db, { root, model, message, spec }) {
  const { provider, id } = splitModel(model);
  const seed = createHash('sha1').update(`${model}:${root}:${Date.now()}`).digest('hex').slice(0, 8);
  const sessionId = `ses_${id.replace(/[^a-zA-Z0-9]/g, '_')}_${seed}`;
  const created = Date.now();
  const steps = Math.max(1, spec.steps ?? 2);
  const tools = Array.isArray(spec.tools) ? spec.tools : [];
  const failedTools = Number.isFinite(spec.failed) ? spec.failed : 0;

  const projectId = process.env.EFFORT_METER_FAKE_PROJECT_ID || 'p1';
  db.prepare(
    'INSERT INTO session_v2 (id, project_id, parent_id, directory, title, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(sessionId, projectId, null, root, `[effort-meter] ${model}`, created, created + steps * 1000);

  const insMessage = db.prepare(
    'INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  let seq = 0;
  let toolIndex = 0;
  for (let s = 0; s < steps; s++) {
    const mCreated = created + s * 1000;
    const mCompleted = mCreated + 900;
    const msgId = `${sessionId}-m${s}`;
    insMessage.run(
      msgId,
      sessionId,
      'assistant',
      seq++,
      mCreated,
      mCompleted,
      JSON.stringify({
        model: { id, providerID: provider },
        tokens: { input: 100, output: 50, reasoning: 10, cache: { read: 0, write: 0 } },
        cost: 0.001,
        time: { created: mCreated, completed: mCompleted },
      }),
    );
    // Часть инструментов приписываем первому сообщению.
    if (s === 0) {
      for (const name of tools) {
        db.prepare(
          'INSERT INTO session_part (id, message_id, session_id, type, time_created, data) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(
          `${sessionId}-p${toolIndex}`,
          msgId,
          sessionId,
          'tool',
          mCreated,
          JSON.stringify({
            name,
            state: { status: toolIndex < failedTools ? 'error' : 'completed' },
          }),
        );
        toolIndex += 1;
      }
    }
  }

  if (spec.subagent) {
    const sub = spec.subagent;
    const subId = `${sessionId}-sub`;
    db.prepare(
      'INSERT INTO session_v2 (id, project_id, parent_id, directory, title, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(subId, projectId, sessionId, root, `[effort-meter] ${model} subagent`, created + 1, created + 2000);
    const subSteps = Math.max(1, sub.steps ?? 1);
    for (let s = 0; s < subSteps; s++) {
      insMessage.run(
        `${subId}-m${s}`,
        subId,
        'assistant',
        seq++,
        created + 1000 + s,
        created + 1500 + s,
        JSON.stringify({
          model: { id, providerID: provider },
          tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 0, write: 0 } },
          cost: 0.001,
          time: { created: created + 1000 + s, completed: created + 1500 + s },
        }),
      );
    }
    for (const name of (sub.tools || [])) {
      db.prepare(
        'INSERT INTO session_part (id, message_id, session_id, type, time_created, data) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        `${subId}-p0`,
        `${subId}-m0`,
        subId,
        'tool',
        created + 1000,
        JSON.stringify({ name, state: { status: 'completed' } }),
      );
    }
  }

  void message;
  void path;
  return sessionId;
}

main();
