import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { SESSION_COOKIE, createSession, loadUser, requireUser, verifyPassword } from './auth.js';
import {
  MAX_CONTENT_BYTES, MAX_UPLOAD_BYTES, ValidationError,
  importFile, normalizeTitle, sanitizeContent,
} from './content.js';

const ROLES = ['viewer', 'editor'];

export function createApp(db, { staticDir, secureCookies = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(loadUser(db));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  async function accessFor(doc, userId) {
    if (!doc) return null;
    if (doc.owner_id === userId) return 'owner';
    const result = await db.query(
      'SELECT role FROM document_shares WHERE document_id = $1 AND user_id = $2',
      [doc.id, userId]
    );
    return result.rows[0]?.role ?? null;
  }

  async function loadDoc(req, allowed) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Document not found.', 404);
    const result = await db.query(
      `SELECT d.*, u.name AS owner_name, u.email AS owner_email
       FROM documents d JOIN users u ON u.id = d.owner_id
       WHERE d.id = $1`,
      [id]
    );
    const doc = result.rows[0];
    const role = await accessFor(doc, req.user.id);
    if (!role) throw new ValidationError('Document not found.', 404);
    if (!allowed.includes(role)) {
      throw new ValidationError(
        role === 'viewer' ? 'You have view-only access to this document.' : 'Only the owner can do that.',
        403
      );
    }
    return { doc, role };
  }

  const toShare = (share) => ({
    userId: share.user_id, name: share.name, email: share.email, role: share.role,
  });

  async function serializeDoc(doc, role, userId = null) {
    const result = {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      version: doc.version,
      updatedAt: doc.updated_at,
      createdAt: doc.created_at,
      owner: { id: doc.owner_id, name: doc.owner_name, email: doc.owner_email },
      role,
    };
    if (role === 'owner') {
      const shares = await db.query(
        `SELECT u.id AS user_id, u.name, u.email, s.role
         FROM document_shares s JOIN users u ON u.id = s.user_id
         WHERE s.document_id = $1 ORDER BY u.name`,
        [doc.id]
      );
      result.shares = shares.rows.map(toShare);
    }
    if (role === 'viewer') {
      const request = await db.query(
        `SELECT status, requested_at AS "requestedAt", resolved_at AS "resolvedAt"
         FROM access_requests
         WHERE document_id = $1 AND user_id = $2
         ORDER BY id DESC LIMIT 1`,
        [doc.id, userId]
      );
      result.accessRequest = request.rows[0];
    }
    return result;
  }

  async function listPendingRequests(documentId) {
    const result = await db.query(
      `SELECT ar.id, ar.status, ar.requested_at AS "requestedAt",
              ar.resolved_at AS "resolvedAt", u.id AS "userId", u.name, u.email
       FROM access_requests ar
       JOIN users u ON u.id = ar.user_id
       WHERE ar.document_id = $1 AND ar.status = 'pending'
       ORDER BY ar.requested_at DESC, ar.id DESC`,
      [documentId]
    );
    return result.rows;
  }

  // ---- Auth --------------------------------------------------------------
  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      throw new ValidationError('Email and password are required.');
    }
    const result = await db.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email.trim()]);
    const user = result.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new ValidationError('Incorrect email or password.', 401);
    }
    const token = await createSession(db, user.id);
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 7 * 24 * 3600 * 1000,
    });
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) await db.query('DELETE FROM sessions WHERE token = $1', [token]);
    res.clearCookie(SESSION_COOKIE);
    res.status(204).end();
  });

  app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));

  app.get('/api/users', requireUser, async (req, res) => {
    const result = await db.query(
      'SELECT id, name, email FROM users WHERE id != $1 ORDER BY name',
      [req.user.id]
    );
    res.json({ users: result.rows });
  });

  // ---- Documents ---------------------------------------------------------
  app.get('/api/documents', requireUser, async (req, res) => {
    const [owned, shared] = await Promise.all([
      db.query(
        `SELECT d.id, d.title, d.updated_at, COUNT(s.user_id)::int AS share_count
         FROM documents d
         LEFT JOIN document_shares s ON s.document_id = d.id
         WHERE d.owner_id = $1
         GROUP BY d.id, d.title, d.updated_at
         ORDER BY d.updated_at DESC, d.id DESC`,
        [req.user.id]
      ),
      db.query(
        `SELECT d.id, d.title, d.updated_at, s.role,
                u.name AS owner_name, u.email AS owner_email
         FROM document_shares s
         JOIN documents d ON d.id = s.document_id
         JOIN users u ON u.id = d.owner_id
         WHERE s.user_id = $1 ORDER BY d.updated_at DESC, d.id DESC`,
        [req.user.id]
      ),
    ]);
    res.json({
      owned: owned.rows.map((doc) => ({
        id: doc.id, title: doc.title, updatedAt: doc.updated_at, shareCount: doc.share_count, role: 'owner',
      })),
      shared: shared.rows.map((doc) => ({
        id: doc.id, title: doc.title, updatedAt: doc.updated_at, role: doc.role,
        owner: { name: doc.owner_name, email: doc.owner_email },
      })),
    });
  });

  app.post('/api/documents', requireUser, async (req, res) => {
    const title = normalizeTitle(req.body?.title);
    const content = sanitizeContent(req.body?.content ?? '');
    const inserted = await db.query(
      'INSERT INTO documents (owner_id, title, content) VALUES ($1, $2, $3) RETURNING id',
      [req.user.id, title, content]
    );
    const loaded = await db.query(
      `SELECT d.*, u.name AS owner_name, u.email AS owner_email
       FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = $1`,
      [inserted.rows[0].id]
    );
    res.status(201).json({ document: await serializeDoc(loaded.rows[0], 'owner') });
  });

  app.post('/api/documents/import', requireUser, upload.single('file'), async (req, res) => {
    if (!req.file) throw new ValidationError('Choose a file to upload.');
    const { title, content } = await importFile(req.file);
    const inserted = await db.query(
      'INSERT INTO documents (owner_id, title, content) VALUES ($1, $2, $3) RETURNING id',
      [req.user.id, title, content]
    );
    const loaded = await db.query(
      `SELECT d.*, u.name AS owner_name, u.email AS owner_email
       FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = $1`,
      [inserted.rows[0].id]
    );
    res.status(201).json({ document: await serializeDoc(loaded.rows[0], 'owner') });
  });

  app.get('/api/documents/:id', requireUser, async (req, res) => {
    const { doc, role } = await loadDoc(req, ['owner', 'editor', 'viewer']);
    res.json({ document: await serializeDoc(doc, role, req.user.id) });
  });

  app.patch('/api/documents/:id', requireUser, async (req, res) => {
    const { doc, role } = await loadDoc(req, ['owner', 'editor']);
    const body = req.body ?? {};
    if (body.title === undefined && body.content === undefined) {
      throw new ValidationError('Nothing to update.');
    }
    if (body.version !== undefined && body.version !== doc.version) {
      return res.status(409).json({
        error: 'This document was changed by someone else. Reload to get the latest version.',
        document: await serializeDoc(doc, role, req.user.id),
      });
    }
    const title = body.title !== undefined ? normalizeTitle(body.title) : doc.title;
    let content = doc.content;
    if (body.content !== undefined) {
      if (typeof body.content !== 'string') throw new ValidationError('Content must be HTML text.');
      content = sanitizeContent(body.content);
      if (Buffer.byteLength(content) > MAX_CONTENT_BYTES) {
        throw new ValidationError('This document is too large to save (1 MB limit).', 413);
      }
    }

    const values = [title, content, doc.id];
    const versionCondition = body.version === undefined ? '' : ` AND version = $4`;
    if (body.version !== undefined) values.push(body.version);
    const updated = await db.query(
      `UPDATE documents
       SET title = $1, content = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3${versionCondition}
       RETURNING id`,
      values
    );
    if (!updated.rowCount) {
      const latest = await db.query(
        `SELECT d.*, u.name AS owner_name, u.email AS owner_email
         FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = $1`,
        [doc.id]
      );
      return res.status(409).json({
        error: 'This document was changed by someone else. Reload to get the latest version.',
        document: await serializeDoc(latest.rows[0], role, req.user.id),
      });
    }
    const refreshed = await db.query(
      `SELECT d.*, u.name AS owner_name, u.email AS owner_email
       FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = $1`,
      [doc.id]
    );
    res.json({ document: await serializeDoc(refreshed.rows[0], role, req.user.id) });
  });

  app.delete('/api/documents/:id', requireUser, async (req, res) => {
    const { doc } = await loadDoc(req, ['owner']);
    await db.query('DELETE FROM documents WHERE id = $1', [doc.id]);
    res.status(204).end();
  });

  // ---- Sharing -----------------------------------------------------------
  app.post('/api/documents/:id/shares', requireUser, async (req, res) => {
    const { doc } = await loadDoc(req, ['owner']);
    const { email, role = 'editor' } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim()) throw new ValidationError('Enter an email address.');
    if (!ROLES.includes(role)) throw new ValidationError('Role must be "viewer" or "editor".');
    const targetResult = await db.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email.trim()]);
    const target = targetResult.rows[0];
    if (!target) throw new ValidationError(`No user with the email ${email.trim()}.`, 404);
    if (target.id === doc.owner_id) throw new ValidationError('You already own this document.');
    await db.query(
      `INSERT INTO document_shares (document_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (document_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [doc.id, target.id, role]
    );
    const shares = await db.query(
      `SELECT u.id AS user_id, u.name, u.email, s.role
       FROM document_shares s JOIN users u ON u.id = s.user_id
       WHERE s.document_id = $1 ORDER BY u.name`,
      [doc.id]
    );
    res.status(201).json({ shares: shares.rows.map(toShare) });
  });

  app.delete('/api/documents/:id/shares/:userId', requireUser, async (req, res) => {
    const { doc } = await loadDoc(req, ['owner']);
    await db.query(
      'DELETE FROM document_shares WHERE document_id = $1 AND user_id = $2',
      [doc.id, Number(req.params.userId)]
    );
    const shares = await db.query(
      `SELECT u.id AS user_id, u.name, u.email, s.role
       FROM document_shares s JOIN users u ON u.id = s.user_id
       WHERE s.document_id = $1 ORDER BY u.name`,
      [doc.id]
    );
    res.json({ shares: shares.rows.map(toShare) });
  });

  // ---- Access requests ---------------------------------------------------
  app.post('/api/documents/:id/access-request', requireUser, async (req, res) => {
    const { doc, role } = await loadDoc(req, ['viewer']);
    if (role !== 'viewer') throw new ValidationError('You already have access to edit this document.');

    const pending = await db.query(
      `SELECT id FROM access_requests
       WHERE document_id = $1 AND user_id = $2 AND status = 'pending' LIMIT 1`,
      [doc.id, req.user.id]
    );
    if (pending.rowCount) return res.json({ accessRequest: { status: 'pending' } });

    await db.query(
      `INSERT INTO access_requests (document_id, user_id, status)
       VALUES ($1, $2, 'pending')`,
      [doc.id, req.user.id]
    );
    res.status(201).json({ accessRequest: { status: 'pending' } });
  });

  app.get('/api/documents/:id/access-requests', requireUser, async (req, res) => {
    const { doc } = await loadDoc(req, ['owner']);
    res.json({ requests: await listPendingRequests(doc.id) });
  });

  app.patch('/api/documents/:id/access-requests/:requestId', requireUser, async (req, res) => {
    const { doc } = await loadDoc(req, ['owner']);
    const action = req.body?.action;
    if (!['approve', 'deny'].includes(action)) {
      throw new ValidationError('Action must be "approve" or "deny".');
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query(
        'SELECT * FROM access_requests WHERE id = $1 AND document_id = $2 FOR UPDATE',
        [Number(req.params.requestId), doc.id]
      );
      const accessRequest = selected.rows[0];
      if (!accessRequest) throw new ValidationError('Access request not found.', 404);
      if (accessRequest.status !== 'pending') {
        throw new ValidationError('This access request has already been resolved.');
      }
      if (action === 'approve') {
        await client.query(
          `INSERT INTO document_shares (document_id, user_id, role)
           VALUES ($1, $2, 'editor')
           ON CONFLICT (document_id, user_id) DO UPDATE SET role = 'editor'`,
          [doc.id, accessRequest.user_id]
        );
      }
      await client.query(
        `UPDATE access_requests SET status = $1, resolved_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [action === 'approve' ? 'approved' : 'denied', accessRequest.id]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const shares = await db.query(
      `SELECT u.id AS user_id, u.name, u.email, s.role
       FROM document_shares s JOIN users u ON u.id = s.user_id
       WHERE s.document_id = $1 ORDER BY u.name`,
      [doc.id]
    );
    res.json({ requests: await listPendingRequests(doc.id), shares: shares.rows.map(toShare) });
  });

  // Presence is a short-lived lease refreshed by open document pages.
  app.post('/api/documents/:id/presence', requireUser, async (req, res) => {
    const { doc } = await loadDoc(req, ['owner', 'editor', 'viewer']);
    await db.query(
      `INSERT INTO document_presence (document_id, user_id, last_seen_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP)
       ON CONFLICT (document_id, user_id)
       DO UPDATE SET last_seen_at = CURRENT_TIMESTAMP`,
      [doc.id, req.user.id]
    );
    await db.query(
      `DELETE FROM document_presence WHERE last_seen_at < CURRENT_TIMESTAMP - INTERVAL '1 minute'`
    );
    const users = await db.query(
      `SELECT u.id, u.name, u.email, p.last_seen_at AS "lastSeenAt",
              CASE WHEN u.id = $1 THEN 1 ELSE 0 END AS "isCurrentUser"
       FROM document_presence p
       JOIN users u ON u.id = p.user_id
       JOIN documents d ON d.id = p.document_id
       LEFT JOIN document_shares s ON s.document_id = p.document_id AND s.user_id = p.user_id
       WHERE p.document_id = $2
         AND p.last_seen_at >= CURRENT_TIMESTAMP - INTERVAL '45 seconds'
         AND (d.owner_id = u.id OR s.user_id IS NOT NULL)
       ORDER BY "isCurrentUser" DESC, lower(u.name)`,
      [req.user.id, doc.id]
    );
    res.json({ users: users.rows });
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ValidationError) return res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (2 MB limit).' : err.message;
      return res.status(400).json({ error: msg });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side.' });
  });

  return app;
}
