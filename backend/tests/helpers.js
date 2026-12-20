import mysql from 'mysql2/promise';
import request from 'supertest';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { apiRoutes } from '../src/routes/index.js';
import { migrate } from '../scripts/migrate.js';

// Tests need a dedicated, disposable database. Set TEST_DB_* (or defaults).
export const testEnv = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-secret-test-secret-test-secret-123456',
  DB_HOST: process.env.TEST_DB_HOST || '127.0.0.1',
  DB_PORT: process.env.TEST_DB_PORT || '3306',
  DB_USER: process.env.TEST_DB_USER || 'root',
  DB_PASSWORD: process.env.TEST_DB_PASSWORD || '',
  DB_NAME: process.env.TEST_DB_NAME || 'wp_test',
  CORS_ORIGINS: 'http://localhost:5173',
  DB_ALLOW_PUBLIC_KEY: '1',
};

let ctx;

export async function setup() {
  if (ctx) return ctx;
  const config = loadConfig(testEnv);
  if (!/test/i.test(config.db.database)) {
    throw new Error('Refusing to run tests against a database whose name does not contain "test"');
  }
  // Fresh schema every run: the test database is disposable.
  const admin = await mysql.createConnection({ ...config.db, multipleStatements: true });
  await admin.query('SET FOREIGN_KEY_CHECKS = 0');
  const [tables] = await admin.query(
    'SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?',
    [config.db.database]
  );
  for (const { t } of tables) await admin.query(`DROP TABLE IF EXISTS \`${t}\``);
  await admin.query('SET FOREIGN_KEY_CHECKS = 1');
  await admin.end();
  await migrate(config.db, () => {});

  const pool = createPool(config.db);
  const app = createApp({ config, pool, extraRoutes: [apiRoutes] });
  ctx = { config, pool, app, http: request(app) };
  return ctx;
}

export async function teardown() {
  if (ctx) await ctx.pool.end();
  ctx = null;
}

let counter = 0;
export async function newUser(http, label = 'u') {
  counter += 1;
  const email = `${label}${counter}_${Date.now()}@example.com`;
  const res = await http
    .post('/api/auth/register')
    .send({ email, password: 'password123', displayName: label });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  const token = res.body.data.token;
  const auth = { Authorization: `Bearer ${token}` };
  return { email, token, auth, id: res.body.data.user.id };
}
