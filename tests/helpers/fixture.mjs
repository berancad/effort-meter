import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE project (
  id TEXT PRIMARY KEY,
  worktree TEXT NOT NULL,
  name TEXT
);
CREATE TABLE session_v2 (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  parent_id TEXT,
  directory TEXT,
  title TEXT,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL
);
CREATE TABLE session_message (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE TABLE session_part (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL,
  time_created INTEGER NOT NULL,
  data TEXT NOT NULL
);
`;

/**
 * Создаёт временную базу, повторяющую минимальную схему OpenCode.
 * Запись идёт только в temp; возвращённый путь можно открывать read-only.
 */
export function writeFixture({
  project = { id: 'p1', worktree: '/tmp/effort-project', name: 'effort-project' },
  projects = null,
  sessions = [],
  messages = [],
  parts = [],
  withProjectTable = true,
  withPartsTable = true,
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'effort-meter-'));
  const dbPath = path.join(dir, 'opencode.db');
  const db = new DatabaseSync(dbPath);
  const projectList = projects && projects.length ? projects : (project ? [project] : []);
  const primary = projectList[0] ?? null;
  try {
    // Одна транзакция на всю фикстуру: без неё большие фикстуры (сотни тысяч строк)
    // собираются минуты из-за автокоммита на каждый INSERT.
    db.exec('BEGIN');
    db.exec(SCHEMA);
    if (!withProjectTable) db.exec('DROP TABLE project');
    if (!withPartsTable) db.exec('DROP TABLE session_part');

    if (withProjectTable) {
      const insProject = db.prepare('INSERT INTO project (id, worktree, name) VALUES (?, ?, ?)');
      for (const p of projectList) {
        insProject.run(p.id, p.worktree, p.name ?? path.basename(p.worktree));
      }
    }

    const insSession = db.prepare(
      'INSERT INTO session_v2 (id, project_id, parent_id, directory, title, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const s of sessions) {
      insSession.run(
        s.id,
        s.projectId ?? primary?.id ?? null,
        s.parentId ?? null,
        s.directory ?? primary?.worktree ?? '/tmp',
        s.title ?? s.id,
        s.timeCreated ?? 1_000,
        s.timeUpdated ?? (s.timeCreated ?? 1_000) + 1_000,
      );
    }

    const insMessage = db.prepare(
      'INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    let seq = 0;
    for (const m of messages) {
      const created = m.created ?? m.timeCreated ?? 1_000;
      const completed = m.completed ?? created + 1_000;
      const data = {
        model: m.modelId === null ? {} : { id: m.modelId ?? 'model-a', providerID: m.provider ?? 'prov' },
      };
      if (!m.noTokens) {
        data.tokens = {
          input: m.tokens?.input ?? 0,
          output: m.tokens?.output ?? 0,
          reasoning: m.tokens?.reasoning ?? 0,
          cache: { read: m.tokens?.cacheRead ?? 0, write: m.tokens?.cacheWrite ?? 0 },
        };
      }
      // Стоимость ответа — как в OpenCode (`data.cost`); `noCost` имитирует старую запись.
      if (!m.noCost) data.cost = m.cost ?? 0;
      data.time = { created, completed };
      if (m.content) data.content = m.content;
      insMessage.run(
        m.id,
        m.sessionId,
        m.type ?? 'assistant',
        seq++,
        m.timeCreated ?? created,
        m.timeUpdated ?? completed,
        JSON.stringify(data),
      );
    }

    if (withPartsTable) {
      const insPart = db.prepare(
        'INSERT INTO session_part (id, message_id, session_id, type, time_created, data) VALUES (?, ?, ?, ?, ?, ?)',
      );
      let pid = 0;
      for (const p of parts) {
        insPart.run(
          p.id ?? `part-${pid++}`,
          p.messageId,
          p.sessionId,
          p.type ?? 'tool',
          p.timeCreated ?? 1_000,
          JSON.stringify({
            name: p.name,
            state: {
              status: p.status ?? 'completed',
              ...(p.input ? { input: p.input } : {}),
              ...(p.metadata ? { metadata: p.metadata } : {}),
            },
          }),
        );
      }
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }

  return {
    dir,
    dbPath,
    project: primary,
    projects: projectList,
    projectPath: primary?.worktree ?? dir,
    digest() {
      return createHash('sha256').update(fs.readFileSync(dbPath)).digest('hex');
    },
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}