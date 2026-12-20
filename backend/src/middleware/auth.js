import jwt from 'jsonwebtoken';
import { unauthorized } from '../errors.js';

export function signToken(config, user) {
  return jwt.sign({ sub: String(user.id) }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: config.jwtExpiresIn,
  });
}

// Verifies the Bearer token and loads the user. `req.user.id` is the ONLY
// source of the current user id for every route.
export function requireAuth({ config, pool }) {
  return async (req, res, next) => {
    try {
      const header = req.headers.authorization || '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) throw unauthorized();

      let payload;
      try {
        payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
      } catch {
        throw unauthorized('Invalid or expired token');
      }

      const [rows] = await pool.query(
        'SELECT id, email, display_name FROM users WHERE id = ?',
        [payload.sub]
      );
      if (!rows[0]) throw unauthorized('Invalid or expired token');

      req.user = {
        id: rows[0].id,
        email: rows[0].email,
        displayName: rows[0].display_name,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
