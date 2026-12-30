import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import SQLite from 'better-sqlite3';
import { openDatabase, initializeDatabase } from './db.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(root, '.env.local') });

const sourcePath = process.env.DATABASE_PATH || path.join(root, 'data', 'app.db');
const connectionString = process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) {
  throw new Error('DATABASE_URL_UNPOOLED is required for the SQLite import.');
}
if (new URL(connectionString).hostname.includes('-pooler')) {
  throw new Error('SQLite import requires a direct Neon connection, not a pooled connection.');
}

const sqlite = new SQLite(sourcePath, { readonly: true });
const db = openDatabase(connectionString);
const TABLES = [
  ['users', ['id', 'email', 'name', 'password_hash']],
  ['sessions', ['token', 'user_id', 'created_at']],
  ['documents', ['id', 'owner_id', 'title', 'content', 'version', 'created_at', 'updated_at']],
  ['document_shares', ['document_id', 'user_id', 'role', 'created_at']],
  ['access_requests', ['id', 'document_id', 'user_id', 'status', 'requested_at', 'resolved_at']],
  ['document_presence', ['document_id', 'user_id', 'last_seen_at']],
];

async function importData() {
  try {
    await initializeDatabase(db, { seed: false });
    const existing = await db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM users) AS users,
         (SELECT COUNT(*)::int FROM documents) AS documents`
    );
    if (existing.rows[0].users || existing.rows[0].documents) {
      throw new Error('Neon already contains users or documents; refusing to overwrite existing data.');
    }

    const rowsByTable = new Map(
      TABLES.map(([table]) => [table, sqlite.prepare(`SELECT * FROM ${table}`).all()])
    );
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const [table, columns] of TABLES) {
        const rows = rowsByTable.get(table);
        const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
        const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
        for (const row of rows) {
          await client.query(sql, columns.map((column) => row[column]));
        }
      }
      for (const table of ['users', 'documents', 'access_requests']) {
        await client.query(
          `SELECT setval(
             pg_get_serial_sequence($1, 'id'),
             COALESCE((SELECT MAX(id) FROM ${table}), 1),
             EXISTS (SELECT 1 FROM ${table})
           )`,
          [table]
        );
      }
      await client.query('COMMIT');
      for (const [table, rows] of rowsByTable) {
        console.log(`${table}: imported ${rows.length} row(s)`);
      }
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    sqlite.close();
    await db.end();
  }
}

importData().catch((error) => {
  console.error('SQLite import failed:', error.message);
  process.exitCode = 1;
});
