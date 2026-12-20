import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  // API-mode tests need the backend + a test database: run them with playwright.api.config.js.
  testIgnore: /api-mode\.spec\.js/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4179',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npx vite --port 4179 --strictPort --bypass-lock',
    url: 'http://localhost:4179',
    reuseExistingServer: false,
    timeout: 30000,
    // Local (IndexedDB) mode, whatever .env.local says: Vite never overrides variables already in the environment.
    env: { VITE_API_URL: '' },
  },
});
