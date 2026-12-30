import { attachDatabasePool } from '@vercel/functions';
import { openDatabase } from './server/db.js';
import { createApp } from './server/app.js';

const db = openDatabase();
attachDatabasePool(db);

const app = createApp(db, { secureCookies: true });
app.set('trust proxy', 1);

export default app;
