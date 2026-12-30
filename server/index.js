import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';
import { createApp } from './app.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port = Number(process.env.PORT) || 4000;
const production = process.env.NODE_ENV === 'production';

const db = openDatabase(process.env.DATABASE_PATH || path.join(root, 'data', 'app.db'));
const app = createApp(db, {
  staticDir: path.join(root, 'dist'),
  secureCookies: production,
});

if (production) app.set('trust proxy', 1);

// Express 5 passes listen errors (e.g. port in use) to this callback instead of throwing.
app.listen(port, (err) => {
  if (err) {
    console.error(`Could not start server on port ${port}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Ajaia Docs listening on http://localhost:${port}`);
});
