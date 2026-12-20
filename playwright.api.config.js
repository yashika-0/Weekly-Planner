// API-mode end-to-end run. Starts the backend + Vite (with VITE_API_URL) against a DEDICATED test database.
//
//   E2E_DB_NAME=weekly_planner_e2e_test E2E_DB_USER=... E2E_DB_PASSWORD=... \
//     npx playwright test -c playwright.api.config.js
//
// Optional: E2E_DB_HOST (127.0.0.1), E2E_DB_PORT (3306), E2E_DB_ALLOW_PUBLIC_KEY=1, E2E_API_URL, PW_CHROMIUM_PATH.
// It never reads DB_*, DATABASE_URL, or any .env file, and refuses to start unless E2E_DB_NAME is exactly
// `weekly_planner_test` or `weekly_planner_e2e_test`.
import { defineConfig, devices } from '@playwright/test';

const ALLOWED_DBS = ['weekly_planner_test', 'weekly_planner_e2e_test'];
const dbName = process.env.E2E_DB_NAME;
if (!ALLOWED_DBS.includes(dbName)) {
  throw new Error(
    `Refusing to run API-mode e2e: E2E_DB_NAME must be one of ${ALLOWED_DBS.join(', ')} (got ${JSON.stringify(dbName)}).`
  );
}
if (!process.env.E2E_DB_USER) throw new Error('Refusing to run API-mode e2e: E2E_DB_USER is required.');

const API = process.env.E2E_API_URL || 'http://127.0.0.1:4000';
process.env.E2E_API_URL = API; // lets tests/api-mode.spec.js run (it skips otherwise)
process.env.E2E_DB_NAME_CHECKED = dbName; // read by the spec's own guard
const port = new URL(API).port || '4000';
const exe = process.env.PW_CHROMIUM_PATH;
const launch = exe ? { launchOptions: { executablePath: exe } } : {};

export default defineConfig({
  testDir: './tests',
  testMatch: /api-mode\.spec\.js/,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4180' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...launch } }],
  webServer: [
    {
      command: 'node backend/src/server.js',
      url: `${API}/api/health`,
      reuseExistingServer: false,
      timeout: 30000,
      env: {
        PORT: port,
        NODE_ENV: 'development',
        DATABASE_URL: '',
        DB_HOST: process.env.E2E_DB_HOST || '127.0.0.1',
        DB_PORT: process.env.E2E_DB_PORT || '3306',
        DB_USER: process.env.E2E_DB_USER,
        DB_PASSWORD: process.env.E2E_DB_PASSWORD || '',
        DB_NAME: dbName,
        DB_SSL: '',
        DB_ALLOW_PUBLIC_KEY: process.env.E2E_DB_ALLOW_PUBLIC_KEY || '',
        JWT_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only',
        CORS_ORIGINS: 'http://localhost:4180',
        RATE_LIMIT_DISABLED: '1',
      },
    },
    {
      command: 'npx vite --port 4180 --strictPort --bypass-lock',
      url: 'http://localhost:4180',
      reuseExistingServer: false,
      timeout: 30000,
      env: { VITE_API_URL: API },
    },
  ],
});
