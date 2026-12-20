import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { conflict, unauthorized, wrap } from '../errors.js';
import { parse } from '../middleware/validate.js';
import { requireAuth, signToken } from '../middleware/auth.js';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(254);

const registerSchema = z.object({
  email,
  // bcrypt only uses the first 72 bytes, so cap the length.
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
  displayName: z.string().trim().min(1).max(80).optional(),
});

const loginSchema = z.object({ email, password: z.string().min(1).max(72) });

const publicUser = (u) => ({
  id: String(u.id),
  email: u.email,
  displayName: u.display_name ?? u.displayName ?? null,
});

export function authRouter({ config, pool }) {
  const r = Router();
  const limiter = config.rateLimitDisabled
    ? (req, res, next) => next()
    : rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 20,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
          error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' },
        },
      });

  // Hash used to keep login timing similar when the email does not exist.
  const dummyHash = bcrypt.hashSync('not-a-real-password', config.bcryptRounds);

  r.post(
    '/register',
    limiter,
    wrap(async (req, res) => {
      const body = parse(registerSchema, req.body);
      const hash = await bcrypt.hash(body.password, config.bcryptRounds);
      let id;
      try {
        const [result] = await pool.query(
          'INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?)',
          [body.email, hash, body.displayName ?? null]
        );
        id = result.insertId;
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw conflict('An account with this email already exists');
        throw err;
      }
      const user = { id, email: body.email, display_name: body.displayName ?? null };
      res.status(201).json({
        data: { user: publicUser(user), token: signToken(config, user) },
        message: 'Account created',
      });
    })
  );

  r.post(
    '/login',
    limiter,
    wrap(async (req, res) => {
      const body = parse(loginSchema, req.body);
      const [rows] = await pool.query(
        'SELECT id, email, display_name, password_hash FROM users WHERE email = ?',
        [body.email]
      );
      const user = rows[0];
      const ok = await bcrypt.compare(body.password, user ? user.password_hash : dummyHash);
      if (!user || !ok) throw unauthorized('Invalid email or password');
      res.json({ data: { user: publicUser(user), token: signToken(config, user) } });
    })
  );

  r.get(
    '/me',
    requireAuth({ config, pool }),
    wrap(async (req, res) => {
      res.json({ data: { user: publicUser(req.user) } });
    })
  );

  return r;
}
