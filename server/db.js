import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS documents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  version    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS document_shares (
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (document_id, user_id)
);

CREATE TABLE IF NOT EXISTS access_requests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied')),
  requested_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at  TEXT
);

CREATE TABLE IF NOT EXISTS document_presence (
  document_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (document_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id);
CREATE INDEX IF NOT EXISTS idx_shares_user ON document_shares(user_id);
CREATE INDEX IF NOT EXISTS idx_presence_document ON document_presence(document_id, last_seen_at);
`;

export const SEED_PASSWORD = 'demo1234';

export const SEED_USERS = [
  { email: 'alice@ajaia.test', name: 'Alice' },
  { email: 'bob@ajaia.test', name: 'Bob' },
  { email: 'carol@ajaia.test', name: 'Carol' },
];

const WELCOME_HTML = `<h1>Welcome to Ajaia Docs</h1>
<p>This document is owned by <strong>Alice</strong> and shared with <em>Bob</em> (can edit) and <em>Carol</em> (can view).</p>
<h2>Try it out</h2>
<ul>
  <li><p>Format text with <strong>bold</strong>, <em>italic</em> and <u>underline</u></p></li>
  <li><p>Use headings and bulleted or numbered lists</p></li>
  <li><p>Changes save automatically</p></li>
</ul>
<ol>
  <li><p>Sign in as Bob to edit this doc</p></li>
  <li><p>Sign in as Carol to see read-only access</p></li>
</ol>`;

/**
 * Opens (or creates) the SQLite database, applies the schema and seeds demo
 * data the first time. Pass ':memory:' for an isolated test database.
 */
export function openDatabase(file = process.env.DATABASE_PATH || 'data/app.db', { seed = true } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  if (seed) seedDatabase(db);
  return db;
}

export function seedDatabase(db) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (count > 0) {
    const updateName = db.prepare('UPDATE users SET name = ? WHERE email = ?');
    db.transaction(() => {
      for (const user of SEED_USERS) updateName.run(user.name, user.email);
    })();
    return;
  }

  const insertUser = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
  const ids = {};
  db.transaction(() => {
    for (const u of SEED_USERS) {
      ids[u.email] = insertUser.run(u.email, u.name, hashPassword(SEED_PASSWORD)).lastInsertRowid;
    }
    const docId = db
      .prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)')
      .run(ids['alice@ajaia.test'], 'Welcome to Ajaia Docs', WELCOME_HTML).lastInsertRowid;
    const share = db.prepare('INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)');
    share.run(docId, ids['bob@ajaia.test'], 'editor');
    share.run(docId, ids['carol@ajaia.test'], 'viewer');
  })();
}
