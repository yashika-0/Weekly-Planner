// Current-week rollover tests.
// Run: npx playwright test tests/week-rollover.spec.js
import { test, expect } from '@playwright/test';
import { currentWeekStart, planRollover } from '../src/utils/weekRollover';

// ---------------------------------------------------------------
// Pure logic (local-time dates, so these hold in any time zone)
// ---------------------------------------------------------------
test.describe('Monday-Sunday week calculation', () => {
  const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

  test('Dec 17 2026 (Thursday) is in the week of Dec 14', () => {
    expect(currentWeekStart(at(2026, 12, 17))).toBe('2026-12-14');
  });
  test('Monday 00:00 starts the week; Sunday 23:59 still belongs to it', () => {
    expect(currentWeekStart(at(2026, 12, 14, 0, 0))).toBe('2026-12-14');
    expect(currentWeekStart(at(2026, 12, 20, 23, 59))).toBe('2026-12-14');
  });
  test('week transition: the next minute is a new week', () => {
    expect(currentWeekStart(at(2026, 12, 21, 0, 0))).toBe('2026-12-21');
  });
  test('month and year boundaries', () => {
    expect(currentWeekStart(at(2026, 12, 31))).toBe('2026-12-28');
    expect(currentWeekStart(at(2027, 1, 1))).toBe('2026-12-28');
    expect(currentWeekStart(at(2027, 1, 4))).toBe('2027-01-04');
  });
});

const wk = (id, startDate, status = 'active', extra = {}) => ({
  id, startDate, status, capacities: { mon: 4, tue: 4, wed: 4, thu: 4, fri: 4, sat: 7, sun: 7 },
  fixedCommitments: [], schedule: null, ...extra,
});
const tk = (id, weekId, status = 'active', dependsOn = null) => ({ id, weekId, status, dependsOn });
const NOW = new Date(2026, 11, 17, 12, 0);

test.describe('planRollover', () => {
  test('nothing to do when the active week is the current week', () => {
    expect(planRollover([wk('a', '2026-12-14')], [], NOW)).toBeNull();
  });
  test('nothing to do with no weeks, or a future active week', () => {
    expect(planRollover([], [], NOW)).toBeNull();
    expect(planRollover([wk('f', '2026-12-21')], [], NOW)).toBeNull();
  });
  test('a stale active week is closed and a new week is needed', () => {
    const p = planRollover([wk('s', '2026-09-21')], [], NOW);
    expect(p.startDate).toBe('2026-12-14');
    expect(p.staleWeekIds).toEqual(['s']);
    expect(p.target).toBeNull();
    expect(p.template.id).toBe('s');
  });
  test('an existing active record for the current week is reused (no duplicate)', () => {
    const p = planRollover([wk('s', '2026-09-21'), wk('c', '2026-12-14')], [], NOW);
    expect(p.target.id).toBe('c');
  });
  test('a closed record for the current week is not duplicated or reopened', () => {
    expect(planRollover([wk('s', '2026-09-21'), wk('c', '2026-12-14', 'closed')], [], NOW)).toBeNull();
  });
  test('only unfinished tasks of the stale week are carried; closed weeks are untouched', () => {
    const p = planRollover(
      [wk('old', '2026-08-03', 'closed'), wk('s', '2026-09-21')],
      [tk('a', 's'), tk('b', 's', 'active', 'a'), tk('c', 's', 'done'), tk('d', 'old')],
      NOW
    );
    expect(p.staleWeekIds).toEqual(['s']);
    expect(p.carryByWeek).toEqual({ s: ['a', 'b'] });
  });
  test('several stale active weeks are all handled; newest seeds the template', () => {
    const p = planRollover([wk('x', '2026-09-21'), wk('y', '2026-11-02')], [], NOW);
    expect(p.staleWeekIds).toEqual(['x', 'y']);
    expect(p.template.id).toBe('y');
  });
});

// ---------------------------------------------------------------
// End to end, in a disposable browser profile with a fixed clock
// ---------------------------------------------------------------
async function waitForDb(page) {
  await page.waitForFunction(async () =>
    (await indexedDB.databases()).some((d) => d.name === 'study-planner')
  );
}

async function dump(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('study-planner');
        req.onsuccess = () => {
          const db = req.result;
          const names = ['weeks', 'tasks', 'dailyRecords', 'weeklyReports'];
          const tx = db.transaction(names, 'readonly');
          const out = {};
          names.forEach((n) => {
            const r = tx.objectStore(n).getAll();
            r.onsuccess = () => (out[n] = r.result);
          });
          tx.oncomplete = () => { db.close(); resolve(out); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      })
  );
}

async function seed(page, data) {
  await page.evaluate(
    (d) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('study-planner');
        req.onsuccess = () => {
          const db = req.result;
          const names = Object.keys(d);
          const tx = db.transaction(names, 'readwrite');
          names.forEach((n) => d[n].forEach((row) => tx.objectStore(n).put(row)));
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    data
  );
}

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const emptyDays = () => Object.fromEntries(DAYS.map((d) => [d, []]));

function history() {
  const sepSchedule = { days: { ...emptyDays(), mon: [{ taskId: 'inc1', minutes: 60 }], tue: [{ taskId: 'inc2', minutes: 60 }] }, stats: {}, unscheduled: [] };
  return {
    weeks: [
      wk('w_aug', '2026-08-03', 'closed', { schedule: { days: emptyDays(), stats: {}, unscheduled: [] } }),
      wk('w_sep', '2026-09-21', 'active', { schedule: sepSchedule, capacities: { mon: 2, tue: 3, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 } }),
    ],
    weeklyReports: [{ id: 'r_aug', weekId: 'w_aug', startDate: '2026-08-03', overall: { pct: 80 }, closedAt: 1 }],
    dailyRecords: DAYS.map((d) => ({ id: `w_sep_${d}`, weekId: 'w_sep', day: d, date: '2026-09-21', completedMiniTaskIds: [], completedTaskIds: [], completedCommitmentIds: [] })),
    tasks: [
      { id: 'inc1', name: 'Incomplete 1', estimatedMinutes: 60, weekId: 'w_sep', status: 'active', dependsOn: null, miniTasks: [], deadline: null },
      { id: 'inc2', name: 'Incomplete 2', estimatedMinutes: 60, weekId: 'w_sep', status: 'active', dependsOn: 'inc1', miniTasks: [], deadline: null },
      { id: 'done1', name: 'Done 1', estimatedMinutes: 60, weekId: 'w_sep', status: 'done', dependsOn: null, miniTasks: [], deadline: null },
      { id: 'old1', name: 'Old closed-week task', estimatedMinutes: 60, weekId: 'w_aug', status: 'done', dependsOn: null, miniTasks: [], deadline: null },
    ],
  };
}

async function boot(page, extraSeed) {
  await page.goto('/#/');
  await waitForDb(page);
  const before = history();
  await seed(page, { ...before, ...(extraSeed || {}) });
  await page.reload();
  return before;
}

async function settled(page, startDate) {
  await expect
    .poll(async () => (await dump(page)).weeks.filter((w) => w.startDate === startDate && w.status === 'active').length)
    .toBe(1);
}

test.describe('current-week rollover (browser)', () => {
  test.use({ timezoneId: 'Asia/Calcutta' });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-17T07:00:00Z')); // Thu 12:30 IST
  });

  test('stale Sep 21 week rolls to Dec 14; history and unfinished tasks preserved', async ({ page }) => {
    const before = await boot(page);
    await settled(page, '2026-12-14');
    const after = await dump(page);

    // exactly one record for the current week, capacities copied from the old week
    const current = after.weeks.filter((w) => w.startDate === '2026-12-14');
    expect(current).toHaveLength(1);
    expect(current[0].capacities).toEqual(before.weeks[1].capacities);

    // historical weeks: only status changed on the stale week; closed week untouched
    expect(after.weeks.find((w) => w.id === 'w_aug')).toEqual(before.weeks[0]);
    expect(after.weeks.find((w) => w.id === 'w_sep')).toEqual({ ...before.weeks[1], status: 'closed' });
    expect(after.weeks.filter((w) => w.status === 'active')).toHaveLength(1);

    // reports: old one untouched, one new report for the closed week
    expect(after.weeklyReports.find((r) => r.id === 'r_aug')).toEqual(before.weeklyReports[0]);
    expect(after.weeklyReports.filter((r) => r.weekId === 'w_sep')).toHaveLength(1);

    // daily records of the old week are kept
    expect(after.dailyRecords.filter((r) => r.weekId === 'w_sep')).toHaveLength(7);

    // unfinished tasks moved to the new week with dependencies intact
    const byId = Object.fromEntries(after.tasks.map((t) => [t.id, t]));
    expect(byId.inc1.weekId).toBe(current[0].id);
    expect(byId.inc2.weekId).toBe(current[0].id);
    expect(byId.inc2.dependsOn).toBe('inc1');
    expect(byId.inc1.carriedFrom).toBe('w_sep');
    // completed and historical tasks stay where they were
    expect(byId.done1.weekId).toBe('w_sep');
    expect(byId.old1.weekId).toBe('w_aug');
    expect(after.tasks).toHaveLength(4);
  });

  test('Dashboard and Weekly Planner show the same current week', async ({ page }) => {
    await boot(page);
    await settled(page, '2026-12-14');
    await page.goto('/#/');
    await expect(page.getByText('Week of Dec 14')).toBeVisible();
    await page.goto('/#/planner');
    await expect(page.getByText(/Week of Dec 14/)).toBeVisible();
    await expect(page.getByText(/Sep 21/)).toHaveCount(0);
  });

  test('reloading never creates a duplicate week', async ({ page }) => {
    await boot(page);
    await settled(page, '2026-12-14');
    await page.reload();
    await page.reload();
    await page.waitForTimeout(500);
    const after = await dump(page);
    expect(after.weeks.filter((w) => w.startDate === '2026-12-14')).toHaveLength(1);
    expect(after.weeks).toHaveLength(3);
    expect(after.weeklyReports.filter((r) => r.weekId === 'w_sep')).toHaveLength(1);
  });

  test('an existing active record for the current week is reused', async ({ page }) => {
    const cur = wk('w_dec', '2026-12-14', 'active');
    await boot(page, { weeks: [...history().weeks, cur] });
    await expect
      .poll(async () => (await dump(page)).weeks.find((w) => w.id === 'w_sep')?.status)
      .toBe('closed');
    const after = await dump(page);
    expect(after.weeks.filter((w) => w.startDate === '2026-12-14')).toHaveLength(1);
    expect(after.weeks.find((w) => w.id === 'w_dec')).toMatchObject({ status: 'active', capacities: cur.capacities });
    expect(after.tasks.find((t) => t.id === 'inc1').weekId).toBe('w_dec');
  });

  test('a week that is already current is left completely alone', async ({ page }) => {
    const seedData = { ...history(), weeks: [wk('w_dec', '2026-12-14', 'active')] };
    await page.goto('/#/');
    await waitForDb(page);
    await seed(page, seedData);
    const before = await dump(page);
    await page.reload();
    await page.waitForTimeout(800);
    expect(await dump(page)).toEqual(before);
  });
});

test.describe('week boundary in the browser', () => {
  test('Sunday 23:30 is still the old week, Monday 00:30 is the next (Los Angeles)', async ({ browser }) => {
    for (const [iso, expected] of [
      ['2026-12-21T07:30:00Z', '2026-12-14'], // Sun 23:30 PST
      ['2026-12-21T08:30:00Z', '2026-12-21'], // Mon 00:30 PST
    ]) {
      const ctx = await browser.newContext({ timezoneId: 'America/Los_Angeles', baseURL: 'http://localhost:4179' });
      const page = await ctx.newPage();
      await page.clock.setFixedTime(new Date(iso));
      await page.goto('/#/');
      await waitForDb(page);
      await seed(page, { weeks: [wk('w_old', '2026-09-21')] });
      await page.reload();
      await settled(page, expected);
      await ctx.close();
    }
  });
});
