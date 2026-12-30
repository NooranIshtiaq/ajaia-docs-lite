import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { openDatabase, initializeDatabase } from './db.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(root, '.env.local') });

const connectionString = process.env.DATABASE_URL_UNPOOLED;
if (!connectionString) {
  throw new Error('DATABASE_URL_UNPOOLED is required to run database migrations.');
}
if (new URL(connectionString).hostname.includes('-pooler')) {
  throw new Error('Database migrations require a direct Neon connection, not a pooled connection.');
}

const db = openDatabase(connectionString);
try {
  await initializeDatabase(db);
  console.log('PostgreSQL schema and demo seed are ready.');
} finally {
  await db.end();
}
