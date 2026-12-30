import { readFile } from 'node:fs/promises';
import { Pool, types } from 'pg';
import { hashPassword } from './auth.js';

types.setTypeParser(20, Number);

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

export function openDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to connect to PostgreSQL.');
  }
  return new Pool({
    connectionString,
    max: process.env.VERCEL ? 1 : 10,
  });
}

export async function initializeDatabase(db, { seed = true } = {}) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await db.query(schema);
  if (seed) await seedDatabase(db);
}

export async function seedDatabase(db) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const userIds = {};
    for (const user of SEED_USERS) {
      const existing = await client.query(
        'SELECT id FROM users WHERE lower(email) = lower($1)',
        [user.email]
      );
      if (existing.rowCount) {
        userIds[user.email] = existing.rows[0].id;
        await client.query('UPDATE users SET name = $1 WHERE id = $2', [user.name, userIds[user.email]]);
      } else {
        const inserted = await client.query(
          'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id',
          [user.email, user.name, hashPassword(SEED_PASSWORD)]
        );
        userIds[user.email] = inserted.rows[0].id;
      }
    }

    const documents = await client.query('SELECT COUNT(*)::int AS count FROM documents');
    if (documents.rows[0].count === 0) {
      const insertedDoc = await client.query(
        'INSERT INTO documents (owner_id, title, content) VALUES ($1, $2, $3) RETURNING id',
        [userIds['alice@ajaia.test'], 'Welcome to Ajaia Docs', WELCOME_HTML]
      );
      const docId = insertedDoc.rows[0].id;
      await client.query(
        'INSERT INTO document_shares (document_id, user_id, role) VALUES ($1, $2, $3), ($1, $4, $5)',
        [docId, userIds['bob@ajaia.test'], 'editor', userIds['carol@ajaia.test'], 'viewer']
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
