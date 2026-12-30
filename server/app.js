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

/**
 * Builds the Express app around a database handle so tests can run it against
 * an in-memory database. `staticDir` serves the built React client, if given.
 */
export function createApp(db, { staticDir, secureCookies = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(loadUser(db));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  // ---- Queries -----------------------------------------------------------
  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    doc: db.prepare(`
      SELECT d.*, u.name AS owner_name, u.email AS owner_email
      FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = ?`),
    shareRole: db.prepare('SELECT role FROM document_shares WHERE document_id = ? AND user_id = ?'),
    owned: db.prepare(`
      SELECT d.id, d.title, d.updated_at,
             (SELECT COUNT(*) FROM document_shares s WHERE s.document_id = d.id) AS share_count
      FROM documents d WHERE d.owner_id = ? ORDER BY d.updated_at DESC, d.id DESC`),
    sharedWithMe: db.prepare(`
      SELECT d.id, d.title, d.updated_at, s.role, u.name AS owner_name, u.email AS owner_email
      FROM document_shares s
      JOIN documents d ON d.id = s.document_id
      JOIN users u ON u.id = d.owner_id
      WHERE s.user_id = ? ORDER BY d.updated_at DESC, d.id DESC`),
    sharesForDoc: db.prepare(`
      SELECT u.id AS user_id, u.name, u.email, s.role
      FROM document_shares s JOIN users u ON u.id = s.user_id
      WHERE s.document_id = ? ORDER BY u.name`),
    insertDoc: db.prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)'),
  };

  /** Returns 'owner' | 'editor' | 'viewer' | null for this user on this document. */
  function accessFor(doc, userId) {
    if (!doc) return null;
    if (doc.owner_id === userId) return 'owner';
    return q.shareRole.get(doc.id, userId)?.role ?? null;
  }

  /**
   * Loads the document and checks the user's role. A user without access gets
   * 404, not 403, so document ids do not reveal which documents exist.
   */
  function loadDoc(req, allowed) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Document not found.', 404);
    const doc = q.doc.get(id);
    const role = accessFor(doc, req.user.id);
    if (!role) throw new ValidationError('Document not found.', 404);
    if (!allowed.includes(role)) {
      throw new ValidationError(
        role === 'viewer' ? 'You have view-only access to this document.' : 'Only the owner can do that.',
        403
      );
    }
    return { doc, role };
  }

  function serializeDoc(doc, role, userId = null) {
    const result = {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      version: doc.version,
      updatedAt: doc.updated_at,
      createdAt: doc.created_at,
      owner: { id: doc.owner_id, name: doc.owner_name, email: doc.owner_email },
      role,
      shares: role === 'owner' ? q.sharesForDoc.all(doc.id).map(toShare) : undefined,
    };
    if (role === 'viewer') {
      result.accessRequest = db.prepare(`
        SELECT status, requested_at AS requestedAt, resolved_at AS resolvedAt
        FROM access_requests
        WHERE document_id = ? AND user_id = ?
        ORDER BY id DESC LIMIT 1
      `).get(doc.id, userId);
    }
    return result;
  }

  const toShare = (s) => ({ userId: s.user_id, name: s.name, email: s.email, role: s.role });

  // ---- Auth --------------------------------------------------------------
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      throw new ValidationError('Email and password are required.');
    }
    const user = q.userByEmail.get(email.trim());
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new ValidationError('Incorrect email or password.', 401);
    }
    const token = createSession(db, user.id);
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 7 * 24 * 3600 * 1000,
    });
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.clearCookie(SESSION_COOKIE);
    res.status(204).end();
  });

  app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));

  // Small user directory so the share dialog can suggest people.
  app.get('/api/users', requireUser, (req, res) => {
    const users = db.prepare('SELECT id, name, email FROM users WHERE id != ? ORDER BY name').all(req.user.id);
    res.json({ users });
  });

  // ---- Documents ---------------------------------------------------------
  app.get('/api/documents', requireUser, (req, res) => {
    res.json({
      owned: q.owned.all(req.user.id).map((d) => ({
        id: d.id, title: d.title, updatedAt: d.updated_at, shareCount: d.share_count, role: 'owner',
      })),
      shared: q.sharedWithMe.all(req.user.id).map((d) => ({
        id: d.id, title: d.title, updatedAt: d.updated_at, role: d.role,
        owner: { name: d.owner_name, email: d.owner_email },
      })),
    });
  });

  app.post('/api/documents', requireUser, (req, res) => {
    const title = normalizeTitle(req.body?.title);
    const content = sanitizeContent(req.body?.content ?? '');
    const id = q.insertDoc.run(req.user.id, title, content).lastInsertRowid;
    res.status(201).json({ document: serializeDoc(q.doc.get(id), 'owner') });
  });

  app.post('/api/documents/import', requireUser, upload.single('file'), async (req, res) => {
    if (!req.file) throw new ValidationError('Choose a file to upload.');
    const { title, content } = await importFile(req.file);
    const id = q.insertDoc.run(req.user.id, title, content).lastInsertRowid;
    res.status(201).json({ document: serializeDoc(q.doc.get(id), 'owner') });
  });

  app.get('/api/documents/:id', requireUser, (req, res) => {
    const { doc, role } = loadDoc(req, ['owner', 'editor', 'viewer']);
    res.json({ document: serializeDoc(doc, role, req.user.id) });
  });

  /**
   * Saves title and/or content. The client sends the version it last loaded;
   * if someone else saved in between we answer 409 instead of overwriting.
   */
  app.patch('/api/documents/:id', requireUser, (req, res) => {
    const { doc, role } = loadDoc(req, ['owner', 'editor']);
    const body = req.body ?? {};
    if (body.title === undefined && body.content === undefined) {
      throw new ValidationError('Nothing to update.');
    }
    if (body.version !== undefined && body.version !== doc.version) {
      return res.status(409).json({
        error: 'This document was changed by someone else. Reload to get the latest version.',
        document: serializeDoc(doc, role, req.user.id),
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
    db.prepare(
      `UPDATE documents SET title = ?, content = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`
    ).run(title, content, doc.id);
    res.json({ document: serializeDoc(q.doc.get(doc.id), role) });
  });

  app.delete('/api/documents/:id', requireUser, (req, res) => {
    const { doc } = loadDoc(req, ['owner']);
    db.prepare('DELETE FROM documents WHERE id = ?').run(doc.id);
    res.status(204).end();
  });

  // ---- Sharing -----------------------------------------------------------
  app.post('/api/documents/:id/shares', requireUser, (req, res) => {
    const { doc } = loadDoc(req, ['owner']);
    const { email, role = 'editor' } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim()) throw new ValidationError('Enter an email address.');
    if (!ROLES.includes(role)) throw new ValidationError('Role must be "viewer" or "editor".');
    const target = q.userByEmail.get(email.trim());
    if (!target) throw new ValidationError(`No user with the email ${email.trim()}.`, 404);
    if (target.id === doc.owner_id) throw new ValidationError('You already own this document.');
    db.prepare(
      `INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)
       ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`
    ).run(doc.id, target.id, role);
    res.status(201).json({ shares: q.sharesForDoc.all(doc.id).map(toShare) });
  });

  app.delete('/api/documents/:id/shares/:userId', requireUser, (req, res) => {
    const { doc } = loadDoc(req, ['owner']);
    db.prepare('DELETE FROM document_shares WHERE document_id = ? AND user_id = ?').run(doc.id, Number(req.params.userId));
    res.json({ shares: q.sharesForDoc.all(doc.id).map(toShare) });
  });

  // ---- Access requests ---------------------------------------------------
  app.post('/api/documents/:id/access-request', requireUser, (req, res) => {
    const { doc, role } = loadDoc(req, ['viewer']);
    if (role !== 'viewer') throw new ValidationError('You already have access to edit this document.');

    const pending = db.prepare(`
      SELECT id FROM access_requests
      WHERE document_id = ? AND user_id = ? AND status = 'pending'
      LIMIT 1
    `).get(doc.id, req.user.id);
    if (pending) {
      return res.json({ accessRequest: { status: 'pending' } });
    }

    db.prepare(`
      INSERT INTO access_requests (document_id, user_id, status)
      VALUES (?, ?, 'pending')
    `).run(doc.id, req.user.id);
    res.status(201).json({ accessRequest: { status: 'pending' } });
  });

  app.get('/api/documents/:id/access-requests', requireUser, (req, res) => {
    const { doc } = loadDoc(req, ['owner']);
    const requests = db.prepare(`
      SELECT ar.id, ar.status, ar.requested_at AS requestedAt, ar.resolved_at AS resolvedAt,
             u.id AS userId, u.name, u.email
      FROM access_requests ar
      JOIN users u ON u.id = ar.user_id
      WHERE ar.document_id = ? AND ar.status = 'pending'
      ORDER BY ar.requested_at DESC, ar.id DESC
    `).all(doc.id);
    res.json({ requests });
  });

  app.patch('/api/documents/:id/access-requests/:requestId', requireUser, (req, res) => {
    const { doc } = loadDoc(req, ['owner']);
    const request = db.prepare(
      'SELECT * FROM access_requests WHERE id = ? AND document_id = ?'
    ).get(Number(req.params.requestId), doc.id);
    if (!request) throw new ValidationError('Access request not found.', 404);
    if (request.status !== 'pending') throw new ValidationError('This access request has already been resolved.');

    const action = req.body?.action;
    if (!['approve', 'deny'].includes(action)) {
      throw new ValidationError('Action must be "approve" or "deny".');
    }

    db.transaction(() => {
      if (action === 'approve') {
        db.prepare(`
          INSERT INTO document_shares (document_id, user_id, role)
          VALUES (?, ?, 'editor')
          ON CONFLICT (document_id, user_id) DO UPDATE SET role = 'editor'
        `).run(doc.id, request.user_id);
      }
      db.prepare(`
        UPDATE access_requests
        SET status = ?, resolved_at = datetime('now')
        WHERE id = ?
      `).run(action === 'approve' ? 'approved' : 'denied', request.id);
    })();

    const requests = db.prepare(`
      SELECT ar.id, ar.status, ar.requested_at AS requestedAt, ar.resolved_at AS resolvedAt,
             u.id AS userId, u.name, u.email
      FROM access_requests ar JOIN users u ON u.id = ar.user_id
      WHERE ar.document_id = ? AND ar.status = 'pending'
      ORDER BY ar.requested_at DESC, ar.id DESC
    `).all(doc.id);
    res.json({ requests, shares: q.sharesForDoc.all(doc.id).map(toShare) });
  });

  // Presence is a short-lived lease refreshed by open document pages.
  app.post('/api/documents/:id/presence', requireUser, (req, res) => {
    const { doc } = loadDoc(req, ['owner', 'editor', 'viewer']);
    db.prepare(`
      INSERT INTO document_presence (document_id, user_id, last_seen_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT (document_id, user_id)
      DO UPDATE SET last_seen_at = datetime('now')
    `).run(doc.id, req.user.id);
    db.prepare(`DELETE FROM document_presence WHERE last_seen_at < datetime('now', '-1 minute')`).run();

    const users = db.prepare(`
      SELECT u.id, u.name, u.email, p.last_seen_at AS lastSeenAt,
             CASE WHEN u.id = ? THEN 1 ELSE 0 END AS isCurrentUser
      FROM document_presence p
      JOIN users u ON u.id = p.user_id
      JOIN documents d ON d.id = p.document_id
      WHERE p.document_id = ?
        AND p.last_seen_at >= datetime('now', '-45 seconds')
        AND (d.owner_id = u.id OR EXISTS (
          SELECT 1 FROM document_shares s
          WHERE s.document_id = d.id AND s.user_id = u.id
        ))
      ORDER BY isCurrentUser DESC, u.name COLLATE NOCASE
    `).all(req.user.id, doc.id);
    res.json({ users });
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // ---- Client ------------------------------------------------------------
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  // ---- Errors ------------------------------------------------------------
  app.use((err, _req, res, _next) => {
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
