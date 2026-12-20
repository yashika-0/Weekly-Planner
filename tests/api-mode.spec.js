import { test, expect } from '@playwright/test';

// Runs only through playwright.api.config.js (needs the backend + MySQL).
test.skip(!process.env.E2E_API_URL, 'API mode e2e needs E2E_API_URL');

// Strict guard: only ever run against the dedicated e2e databases.
test.beforeAll(() => {
  const name = process.env.E2E_DB_NAME_CHECKED;
  if (!['weekly_planner_test', 'weekly_planner_e2e_test'].includes(name)) {
    throw new Error('API-mode e2e must be started via playwright.api.config.js with a valid E2E_DB_NAME.');
  }
});

const uniq = () => `${Date.now()}${Math.floor(Math.random() * 1e4)}`;

async function register(page, email) {
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct-horse-9');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('link', { name: 'Tasks' })).toBeVisible();
}

test('register, plan, complete, persist across reload, and isolate users', async ({ page }) => {
  const email = `e2e${uniq()}@example.com`;
  await page.goto('/#/');
  await expect(page.getByRole('heading', { name: 'Sign in to StudyPlanner' })).toBeVisible();
  await register(page, email);

  await page.goto('/#/planner');
  for (const d of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
    await page.getByLabel(d, { exact: true }).fill('3');
  }
  await page.getByRole('button', { name: 'Create week' }).click();

  await page.getByRole('link', { name: 'Tasks' }).click();
  await page.getByRole('button', { name: '+ New task' }).click();
  await page.getByLabel('Task name').fill('Server Task');
  await page.getByLabel('Hours').fill('1');
  await page.getByLabel('Minutes').fill('0');
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page.getByRole('heading', { name: 'Server Task' })).toBeVisible();

  await page.getByRole('link', { name: 'Weekly Planner' }).click();
  await page.getByRole('button', { name: 'Generate weekly plan' }).click();
  await expect(page.getByRole('button', { name: 'Regenerate plan' })).toBeVisible();

  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await page.getByLabel('Day', { exact: true }).selectOption('mon');
  const card = page.locator('.entry-card', { hasText: 'Server Task' }).first();
  const check = card.getByRole('checkbox', { name: 'Mark complete' });
  await check.click();
  await expect(check).toBeChecked();

  await page.reload();
  await page.getByLabel('Day', { exact: true }).selectOption('mon');
  const again = page.locator('.entry-card', { hasText: 'Server Task' }).first().getByRole('checkbox', { name: 'Mark complete' });
  await expect(again).toBeChecked();

  // Sign out -> a second user sees nothing of the first user's data.
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to StudyPlanner' })).toBeVisible();
  await register(page, `e2e${uniq()}b@example.com`);
  await page.getByRole('link', { name: 'Tasks' }).click();
  await expect(page.getByText('Server Task')).toHaveCount(0);
});

test('wrong password is rejected with a visible error', async ({ page }) => {
  await page.goto('/#/');
  await page.getByLabel('Email').fill('nobody@example.com');
  await page.getByLabel('Password').fill('not-the-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('local IndexedDB data can be backed up and imported without being changed', async ({ page }) => {
  await page.goto('/#/');
  // Seed a local planner DB (as the offline version would have left it).
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('study-planner', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of ['weeks', 'folders', 'weeklyReports']) db.createObjectStore(s, { keyPath: 'id' });
        const t = db.createObjectStore('tasks', { keyPath: 'id' });
        t.createIndex('weekId', 'weekId'); t.createIndex('folderId', 'folderId');
        const d = db.createObjectStore('dailyRecords', { keyPath: 'id' });
        d.createIndex('weekId', 'weekId');
        db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['weeks', 'tasks'], 'readwrite');
        tx.objectStore('weeks').put({ id: 'lw1', startDate: '2026-01-05', status: 'closed', capacities: { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 0, sun: 0 }, fixedCommitments: [], schedule: null, createdAt: 1 });
        tx.objectStore('tasks').put({ id: 'lt1', name: 'Legacy Task', estimatedMinutes: 45, weekId: 'lw1', dependsOn: null, miniTasks: [], status: 'active' });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });

  await register(page, `e2e${uniq()}c@example.com`);
  await page.goto('/#/settings');
  await expect(page.getByText(/1 tasks, 1 weeks/)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup (JSON)' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/weekly-planner-backup/);
  await page.getByRole('button', { name: 'Check import' }).click();
  await expect(page.getByText('Ready to import')).toBeVisible();
  await page.getByRole('button', { name: 'Import into my account' }).click();
  await expect(page.getByText(/Import complete/)).toBeVisible();

  await page.getByRole('link', { name: 'Tasks' }).click();
  await expect(page.getByRole('heading', { name: 'Legacy Task' })).toBeVisible();

  // Local copy untouched.
  const local = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('study-planner');
    req.onsuccess = () => {
      const g = req.result.transaction('tasks').objectStore('tasks').getAll();
      g.onsuccess = () => { req.result.close(); resolve(g.result); };
    };
  }));
  expect(local).toHaveLength(1);
  expect(local[0].id).toBe('lt1');
});
