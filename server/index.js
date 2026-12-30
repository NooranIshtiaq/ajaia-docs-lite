import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { openDatabase, initializeDatabase } from './db.js';
import { createApp } from './app.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(root, '.env.local') });

const port = Number(process.env.PORT) || 4000;
const production = process.env.NODE_ENV === 'production';

async function start() {
  const db = openDatabase();
  await initializeDatabase(db);
  const app = createApp(db, {
    staticDir: path.join(root, 'public'),
    secureCookies: production,
  });

  if (production) app.set('trust proxy', 1);
  app.listen(port, (err) => {
    if (err) {
      console.error(`Could not start server on port ${port}: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Ajaia Docs listening on http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error('Could not start Ajaia Docs:', error.message);
  process.exitCode = 1;
});
