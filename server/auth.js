import crypto from 'node:crypto';

export const SESSION_COOKIE = 'ajaia_session';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

export async function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
}

/** Express middleware: attaches req.user when a valid session cookie is present. */
export function loadUser(db) {
  return async (req, _res, next) => {
    try {
      const token = req.cookies?.[SESSION_COOKIE];
      if (!token) {
        req.user = null;
      } else {
        const result = await db.query(
          `SELECT u.id, u.email, u.name
           FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token = $1`,
          [token]
        );
        req.user = result.rows[0] ?? null;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  next();
}
