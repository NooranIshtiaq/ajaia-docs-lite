import express from 'express';
import { attachDatabasePool } from '@vercel/functions';
import { openDatabase } from './server/db.js';
import { createApp } from './server/app.js';

const db = openDatabase();
attachDatabasePool(db);

const app = express();
app.set('trust proxy', 1);
app.use(createApp(db, { secureCookies: true }));

export default app;
