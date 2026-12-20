import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { notFoundHandler, errorHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';

export function createApp({ config, pool, extraRoutes = [] }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind a hosting proxy (rate limit uses real IP)

  app.use(helmet());
  app.use(
    cors({
      origin(origin, cb) {
        // No Origin header = curl / Postman / server-to-server.
        if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
        return cb(new Error('Not allowed by CORS'));
      },
      allowedHeaders: ['Content-Type', 'Authorization'],
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    })
  );
  // The one-time import accepts a larger body; everything else is capped at 1mb.
  app.use('/api/import', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ data: { status: 'ok' } });
    } catch {
      res.status(503).json({ error: { code: 'DB_DOWN', message: 'Database unavailable' } });
    }
  });

  app.use('/api/auth', authRouter({ config, pool }));
  for (const mount of extraRoutes) mount(app, { config, pool });

  app.use(notFoundHandler);
  app.use(errorHandler(config));
  return app;
}
