import { newDb } from 'pg-mem';
import { readFile } from 'node:fs/promises';
import { seedDatabase, SEED_PASSWORD } from '../server/db.js';

export async function createTestDatabase() {
  const memory = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = memory.adapters.createPg();
  const db = new Pool();
  const schema = await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8');
  await db.query(schema.replaceAll('TIMESTAMPTZ', 'TIMESTAMP'));
  await seedDatabase(db);
  return db;
}

export { SEED_PASSWORD };
