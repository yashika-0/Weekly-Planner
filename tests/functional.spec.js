import { test, expect } from '@playwright/test';

async function inspectStudyPlannerDB(page) {
  return page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const entry = dbs.find((d) => d.name === 'study-planner');
    return await new Promise((resolve, reject) => {
      const req = indexedDB.open('study-planner');
      req.onsuccess = () => {
        const db = req.result;
        const stores = Array.from(db.objectStoreNames).sort();
        const tx = db.transaction(stores, 'readonly');
        const dump = {};
        for (const s of stores) {
          const r = tx.objectStore(s).getAll();
          r.onsuccess = () => {
            dump[s] = r.result;
          };
        }
        tx.oncomplete = () => {
          const result = {
            name: db.name,
            version: db.version,
            listedVersion: entry?.version ?? null,
            stores,
            dump,
          };
          db.close();
          resolve(result);
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
}

test.describe('Functional workflows and IndexedDB integrity', () => {
  test('week creation syncs daily capacity editor without remounting and preserves user edits', async ({ page }) => {
    await page.goto('/#/planner');
    await expect(page.getByRole('heading', { name: 'Set up this week' })).toBeVisible();

    // Test Customize days toggle first, then switch back to Whole week and create
    await page.getByRole('button', { name: 'Customize days' }).click();
    await expect(page.getByText('Available days')).toBeVisible();
    await page.getByRole('button', { name: 'Whole week' }).click();
    await page.getByRole('button', { name: 'Create week' }).click();

    // Immediately click Edit on Daily capacity WITHOUT leaving the page
    await expect(page.getByRole('heading', { name: 'Daily capacity' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit' }).click();

    // All 7 days had non-zero default capacity (4h/7h), so all checkboxes must be checked & inputs enabled
    const monCheck = page.getByRole('checkbox', { name: 'Monday available' });
    const monHours = page.getByLabel('Monday available hours');
    await expect(monCheck).toBeChecked();
    await expect(monHours).toBeEnabled();
    await expect(monHours).toHaveValue('4');

    // Clearing/typing 0 in the hours input must NOT uncheck or disable Monday
    await monHours.fill('0');
    await expect(monCheck).toBeChecked();
    await expect(monHours).toBeEnabled();
    await monHours.fill('5.5');
    await expect(monHours).toHaveValue('5.5');

    // Unchecking Monday sets hours to 0 & disables input; rechecking restores remembered 5.5
    await monCheck.uncheck();
    await expect(monCheck).not.toBeChecked();
    await expect(monHours).toBeDisabled();
    await expect(monHours).toHaveValue('0');

    await monCheck.check();
    await expect(monCheck).toBeChecked();
    await expect(monHours).toBeEnabled();
    await expect(monHours).toHaveValue('5.5');

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.day-cell', { hasText: 'Monday' })).toContainText('5.5h');
  });

  test('full planner lifecycle: folders, tasks, dependencies, mini-tasks, commitments, auto-split, over-capacity, today, report, carry-forward, history, settings, and DB integrity', async ({ page }) => {
    // 1. Create a week with constrained Monday capacity so we test commitments, auto-split, and over-capacity
    await page.goto('/#/planner');
    await page.getByLabel('Monday', { exact: true }).fill('3');
    await page.getByLabel('Tuesday', { exact: true }).fill('3');
    await page.getByLabel('Wednesday', { exact: true }).fill('2');
    await page.getByLabel('Thursday', { exact: true }).fill('0');
    await page.getByLabel('Friday', { exact: true }).fill('0');
    await page.getByLabel('Saturday', { exact: true }).fill('0');
    await page.getByLabel('Sunday', { exact: true }).fill('0');
    await page.getByRole('button', { name: 'Create week' }).click();

    // 2. Add and remove a commitment, then add a real Monday 1h commitment
    await page.getByLabel('Commitment name').fill('Temp Sync');
    await page.getByLabel('Commitment day').selectOption('mon');
    await page.getByLabel('Commitment hours').fill('1');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('Temp Sync — Monday · 1h')).toBeVisible();
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('Temp Sync')).not.toBeVisible();

    await page.getByLabel('Commitment name').fill('CodeChef Contest');
    await page.getByLabel('Commitment day').selectOption('mon');
    await page.getByLabel('Commitment hours').fill('1');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('CodeChef Contest — Monday · 1h')).toBeVisible();

    // 3. Navigate to Tasks and test creation, folder creation, dependencies, mini-tasks, edit, cancel delete, delete
    await page.getByRole('link', { name: 'Tasks' }).click();

    // Task 1: Foundation task in new folder "Algorithms" (1h -> fits Monday)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('DP Basics');
    await page.getByLabel('Hours').fill('1');
    await page.getByLabel('Minutes').fill('0');
    await page.getByLabel('New folder (optional)').fill('Algorithms');
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(page.getByRole('heading', { name: 'DP Basics' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Algorithms' })).toBeVisible();

    // Task 2: Dependent task with mini-tasks in same folder (2h -> splits across Mon 1h + Tue 1h or fits Tue)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('Graph Traversal');
    await page.getByLabel('Hours').fill('2');
    await page.getByLabel('Minutes').fill('0');
    await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'Algorithms' });
    await page.getByLabel('Depends on (optional)').selectOption({ label: 'DP Basics' });
    await page.getByLabel('Mini-tasks (optional)').fill('Read BFS\nCode DFS');
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(page.getByRole('heading', { name: 'Graph Traversal' })).toBeVisible();

    // Task 3: Long plain task (5h -> triggers auto-split across Tue & Wed, plus over-capacity / partial)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('System Design Reading');
    await page.getByLabel('Hours').fill('5');
    await page.getByLabel('Minutes').fill('0');
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(page.getByRole('heading', { name: 'System Design Reading' })).toBeVisible();

    // Task 4: Temporary task to test Edit, Cancel Delete, and Confirm Delete
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('Disposable Task');
    await page.getByLabel('Hours').fill('1');
    await page.getByLabel('Minutes').fill('0');
    await page.getByRole('button', { name: 'Create task' }).click();
    const disposableCard = page.locator('.task-card', { hasText: 'Disposable Task' });
    await expect(disposableCard).toBeVisible();

    // Edit Disposable Task -> Renamed Task
    await disposableCard.getByRole('button', { name: 'Edit' }).click();
    await disposableCard.getByLabel('Task name').fill('Renamed Task');
    await disposableCard.getByRole('button', { name: 'Save changes' }).click();
    const renamedCard = page.locator('.task-card', { hasText: 'Renamed Task' });
    await expect(renamedCard).toBeVisible();

    // Cancel deletion
    page.once('dialog', (dialog) => dialog.dismiss());
    await renamedCard.getByRole('button', { name: 'Delete' }).click();
    await expect(renamedCard).toBeVisible();

    // Confirm deletion
    page.once('dialog', (dialog) => dialog.accept());
    await renamedCard.getByRole('button', { name: 'Delete' }).click();
    await expect(renamedCard).not.toBeVisible();

    // 4. Generate schedule and verify over-capacity, unscheduled, auto-split, and regeneration
    await page.getByRole('link', { name: 'Weekly Planner' }).click();
    await page.getByRole('button', { name: 'Generate weekly plan' }).click();

    await expect(page.getByText('Your weekly workload exceeds your available capacity.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Unscheduled' })).toBeVisible();
    await expect(page.getByText('System Design Reading — only partially fit — remainder left unscheduled')).toBeVisible();
    await expect(page.getByText(/Didn't fit in one sitting — session 1 of 3/)).toBeVisible();

    // Regenerate plan remains idempotent
    await page.getByRole('button', { name: 'Regenerate plan' }).click();
    await expect(page.getByText(/Didn't fit in one sitting — session 1 of 3/)).toBeVisible();

    // 5. Execute on Today page (commitments, tasks, mini-tasks, motivation)
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByLabel('Day', { exact: true }).selectOption('mon');

    // Toggle commitment on Monday
    const contestCheck = page.getByLabel('CodeChef Contest');
    await contestCheck.click();
    await expect(contestCheck).toBeChecked();

    // Complete DP Basics on Monday (Monday has DP Basics + System Design session 1 = 2 actionable items)
    const dpCard = page.locator('.entry-card', { hasText: 'DP Basics' });
    const dpCheck = dpCard.getByRole('checkbox', { name: 'Mark complete' });
    await dpCheck.click();
    await expect(dpCheck).toBeChecked();
    await expect(page.getByText('1 / 2')).toBeVisible();
    await expect(page.getByText('50%')).toBeVisible();

    // Switch to Tuesday where Graph Traversal is scheduled and complete one mini-task
    await page.getByLabel('Day', { exact: true }).selectOption('tue');
    const bfsCheck = page.getByLabel('Read BFS');
    await bfsCheck.click();
    await expect(bfsCheck).toBeChecked();
    await expect(page.getByText('1 / 3')).toBeVisible();

    // Request motivational feedback
    await page.getByRole('button', { name: "Get today's feedback" }).click();
    await expect(page.locator('.feedback-text')).toBeVisible();

    // 6. Verify Dashboard calculations
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByRole('heading', { name: 'Seven-day overview' })).toBeVisible();
    await expect(page.getByText('3 tasks scheduled')).toBeVisible();
    // Monday: 1/2, Tuesday: 1/3, Wednesday: 0/1 => 2 / 6 = 33%
    await expect(page.locator('.bento')).toContainText('33%');
    await expect(page.locator('.bento')).toContainText('2 / 6');

    // 7. Weekly Report -> Carry forward -> Close week
    await page.getByRole('link', { name: 'Weekly Report' }).click();
    await expect(page.locator('.weekly-report-page')).toContainText('33%');
    await expect(page.locator('.weekly-report-page')).toContainText('2/6');

    // Select System Design Reading to carry forward
    await page.getByLabel('System Design Reading').check();
    await page.getByRole('button', { name: 'Close Week' }).click();
    await expect(page.getByRole('heading', { name: 'Week closed' })).toBeVisible();

    // 8. History reflects closed week and streak
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.locator('.history-row')).toContainText('2/6 actionable items');
    await expect(page.locator('.history-pct')).toContainText('33%');
    await expect(page.locator('.history-page')).toContainText('2'); // 2 consistent days (Mon + Tue)

    // 9. Tasks shows Carried forward badge on System Design Reading
    await page.getByRole('link', { name: 'Tasks' }).click();
    const carriedCard = page.locator('.task-card', { hasText: 'System Design Reading' });
    await expect(carriedCard).toContainText('Carried forward');

    // 10. Settings: Refresh Local Data + Set Dark theme + verify data integrity in IndexedDB
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('radio', { name: 'Dark' }).click();
    await page.getByRole('button', { name: 'Refresh Local Data' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    const dbState = await inspectStudyPlannerDB(page);
    expect(dbState.name).toBe('study-planner');
    expect(dbState.version).toBe(1);
    expect(dbState.stores).toEqual([
      'dailyRecords',
      'folders',
      'meta',
      'tasks',
      'weeklyReports',
      'weeks',
    ]);
    expect(dbState.dump.weeks).toHaveLength(1);
    expect(dbState.dump.weeks[0].status).toBe('closed');
    expect(dbState.dump.tasks).toHaveLength(3);
    expect(dbState.dump.folders).toHaveLength(1);
    expect(dbState.dump.dailyRecords).toHaveLength(7);
    expect(dbState.dump.weeklyReports).toHaveLength(1);

    const metaKeys = dbState.dump.meta.map((m) => m.key).sort();
    expect(metaKeys).toEqual(['streaks', 'theme', 'usedMotivationIds']);
    expect(dbState.dump.meta.find((m) => m.key === 'theme')?.value).toBe('dark');
  });

  test('reopenTask restores plain, mini-task, auto-split, and unscheduled tasks and keeps closed reports intact', async ({ page }) => {
    await page.addInitScript(() => {
      const OrigDate = window.Date;
      const base = new OrigDate('2026-12-16T12:00:00').getTime();
      window.Date = class extends OrigDate {
        constructor(...args) {
          if (args.length === 0) {
            super(base + Math.floor(performance.now()));
          } else {
            super(...args);
          }
        }
        static now() {
          return base + Math.floor(performance.now());
        }
      };
    });

    // Set up week: Mon 2h, Tue 2h, Wed 2h
    await page.goto('/#/planner');
    await page.getByLabel('Monday', { exact: true }).fill('2');
    await page.getByLabel('Tuesday', { exact: true }).fill('2');
    await page.getByLabel('Wednesday', { exact: true }).fill('2');
    await page.getByLabel('Thursday', { exact: true }).fill('0');
    await page.getByLabel('Friday', { exact: true }).fill('0');
    await page.getByLabel('Saturday', { exact: true }).fill('0');
    await page.getByLabel('Sunday', { exact: true }).fill('0');
    await page.getByRole('button', { name: 'Create week' }).click();

    await page.getByRole('link', { name: 'Tasks' }).click();

    // 1. Plain scheduled task (1h -> Mon)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('Plain Task');
    await page.getByLabel('Hours').fill('1');
    await page.getByLabel('Minutes').fill('0');
    await page.getByRole('button', { name: 'Create task' }).click();

    // 2. Mini-task scheduled task (1h -> Mon)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('Mini Task');
    await page.getByLabel('Hours').fill('1');
    await page.getByLabel('Minutes').fill('0');
    await page.getByLabel('Mini-tasks (optional)').fill('Step A\nStep B');
    await page.getByRole('button', { name: 'Create task' }).click();

    // 3. Auto-split plain task (4h -> splits across Tue 2h + Wed 2h)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('Auto Split Task');
    await page.getByLabel('Hours').fill('4');
    await page.getByLabel('Minutes').fill('0');
    await page.getByRole('button', { name: 'Create task' }).click();

    // 4. Unscheduled task (not added to week)
    await page.getByRole('button', { name: '+ New task' }).click();
    await page.getByLabel('Task name').fill('Unscheduled Task');
    await page.getByLabel('Hours').fill('1');
    await page.getByLabel('Minutes').fill('0');
    await page.getByLabel('Add this task to the current week').uncheck();
    await page.getByRole('button', { name: 'Create task' }).click();

    // Generate plan
    await page.getByRole('link', { name: 'Weekly Planner' }).click();
    await page.getByRole('button', { name: 'Generate weekly plan' }).click();

    // Complete everything on Today (Mon, Tue, Wed) and Unscheduled Task on Tasks
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByLabel('Day', { exact: true }).selectOption('mon');
    await page.locator('.entry-card', { hasText: 'Plain Task' }).getByRole('checkbox', { name: 'Mark complete' }).click();
    await page.getByLabel('Step A').click();
    await page.getByLabel('Step B').click();
    await expect(page.getByText('3 / 3')).toBeVisible();

    await page.getByLabel('Day', { exact: true }).selectOption('tue');
    const splitTue = page.locator('.entry-card', { hasText: 'Auto Split Task' }).getByRole('checkbox', { name: 'Mark complete' });
    await splitTue.click();
    await expect(splitTue).toBeChecked();

    await page.getByLabel('Day', { exact: true }).selectOption('wed');
    const splitWed = page.locator('.entry-card', { hasText: 'Auto Split Task' }).getByRole('checkbox', { name: 'Mark complete' });
    await splitWed.click();
    await expect(splitWed).toBeChecked();

    // Mark Unscheduled Task complete on Tasks page
    await page.getByRole('link', { name: 'Tasks' }).click();
    const unschedCard = page.locator('.task-card', { hasText: 'Unscheduled Task' });
    await unschedCard.getByRole('button', { name: 'Mark complete' }).click();
    await expect(unschedCard).toContainText('Done');

    // All 4 tasks are Done; Dashboard shows 100% (5/5)
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.locator('.bento')).toContainText('100%');
    await expect(page.locator('.bento')).toContainText('5 / 5');

    // Reopen all 4 task types from Tasks page
    await page.getByRole('link', { name: 'Tasks' }).click();

    // A. Reopen Unscheduled Task
    await unschedCard.getByRole('button', { name: 'Reopen' }).click();
    await expect(unschedCard).toContainText('Active');

    // B. Reopen Plain Task
    const plainCard = page.locator('.task-card', { hasText: 'Plain Task' });
    await plainCard.getByRole('button', { name: 'Reopen' }).click();
    await expect(plainCard).toContainText('Active');

    // C. Reopen Mini Task (previously failed silently)
    const miniCard = page.locator('.task-card', { hasText: 'Mini Task' });
    await miniCard.getByRole('button', { name: 'Reopen' }).click();
    await expect(miniCard).toContainText('Active');

    // D. Reopen Auto Split Task (must clear BOTH Tue and Wed sessions)
    const splitCard = page.locator('.task-card', { hasText: 'Auto Split Task' });
    await splitCard.getByRole('button', { name: 'Reopen' }).click();
    await expect(splitCard).toContainText('Active');

    // Verify Dashboard & Today reflect 0% (0/5) and every checkbox is unchecked
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.locator('.bento')).toContainText('0%');
    await expect(page.locator('.bento')).toContainText('0 / 5');

    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByLabel('Day', { exact: true }).selectOption('mon');
    await expect(page.locator('.entry-card', { hasText: 'Plain Task' }).getByRole('checkbox', { name: 'Mark complete' })).not.toBeChecked();
    await expect(page.getByLabel('Step A')).not.toBeChecked();
    await expect(page.getByLabel('Step B')).not.toBeChecked();
    await page.getByLabel('Day', { exact: true }).selectOption('tue');
    await expect(page.locator('.entry-card', { hasText: 'Auto Split Task' }).getByRole('checkbox', { name: 'Mark complete' })).not.toBeChecked();
    await page.getByLabel('Day', { exact: true }).selectOption('wed');
    await expect(page.locator('.entry-card', { hasText: 'Auto Split Task' }).getByRole('checkbox', { name: 'Mark complete' })).not.toBeChecked();

    // Verify closing a week with Plain Task completed, then reopening Plain Task, preserves the closed report snapshot
    await page.getByLabel('Day', { exact: true }).selectOption('mon');
    const plainToday = page.locator('.entry-card', { hasText: 'Plain Task' }).getByRole('checkbox', { name: 'Mark complete' });
    await plainToday.click();
    await expect(plainToday).toBeChecked();

    await page.getByRole('link', { name: 'Weekly Report' }).click();
    await expect(page.locator('.weekly-report-page')).toContainText('20%');
    await page.getByRole('button', { name: 'Close Week' }).click();
    await expect(page.getByRole('heading', { name: 'Week closed' })).toBeVisible();

    await page.getByRole('link', { name: 'Tasks' }).click();

    // Capture closed-week completion records before reopening
    const beforeReopen = await inspectStudyPlannerDB(page);
    const closedWeekId = beforeReopen.dump.weeks.find(
      (week) => week.status === 'closed'
    )?.id;

    expect(closedWeekId).toBeTruthy();

    const closedRecordsBefore = beforeReopen.dump.dailyRecords
      .filter((record) => record.weekId === closedWeekId);

    await page.locator('.task-card', { hasText: 'Plain Task' })
      .getByRole('button', { name: 'Reopen' }).click();

    await expect(
      page.locator('.task-card', { hasText: 'Plain Task' })
    ).toContainText('Active');

    // Verify closed-week daily records and reports remain unchanged
    const dbState = await inspectStudyPlannerDB(page);

    const closedRecordsAfter = dbState.dump.dailyRecords
      .filter((record) => record.weekId === closedWeekId);

    expect(closedRecordsAfter).toEqual(closedRecordsBefore);

    expect(dbState.dump.weeklyReports).toHaveLength(1);
    expect(dbState.dump.weeklyReports[0].overall.pct).toBe(20);
    expect(dbState.dump.weeklyReports[0].overall.completedItems).toBe(1);
  });
  test('current streak handles today-in-progress, rest days, missed planned days, reopen recalculation, and stale stored meta on reload', async ({ page }) => {
    await page.addInitScript(() => {
      const OrigDate = window.Date;
      const base = new OrigDate('2026-12-16T12:00:00').getTime(); // Wednesday
      window.Date = class extends OrigDate {
        constructor(...args) {
          if (args.length === 0) {
            super(base + Math.floor(performance.now()));
          } else {
            super(...args);
          }
        }
        static now() {
          return base + Math.floor(performance.now());
        }
      };
    });

    // Week: Mon 2h, Tue 2h, Wed 2h (today), Thu-Sun 0h
    await page.goto('/#/planner');
    await page.getByLabel('Monday', { exact: true }).fill('2');
    await page.getByLabel('Tuesday', { exact: true }).fill('2');
    await page.getByLabel('Wednesday', { exact: true }).fill('2');
    await page.getByLabel('Thursday', { exact: true }).fill('0');
    await page.getByLabel('Friday', { exact: true }).fill('0');
    await page.getByLabel('Saturday', { exact: true }).fill('0');
    await page.getByLabel('Sunday', { exact: true }).fill('0');
    await page.getByRole('button', { name: 'Create week' }).click();

    await page.getByRole('link', { name: 'Tasks' }).click();
    for (const [name, hrs] of [['Mon Work', '2'], ['Tue Work', '2'], ['Wed Work', '2']]) {
      await page.getByRole('button', { name: '+ New task' }).click();
      await page.getByLabel('Task name').fill(name);
      await page.getByLabel('Hours').fill(hrs);
      await page.getByLabel('Minutes').fill('0');
      await page.getByRole('button', { name: 'Create task' }).click();
    }

    await page.getByRole('link', { name: 'Weekly Planner' }).click();
    await page.getByRole('button', { name: 'Generate weekly plan' }).click();

    // Case 1: Complete Mon & Tue while Wed (today) is incomplete -> Current = 2, Longest = 2, Consistent = 2
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByLabel('Day', { exact: true }).selectOption('mon');
    const monBox = page.locator('.entry-card', { hasText: 'Mon Work' }).getByRole('checkbox', { name: 'Mark complete' });
    await monBox.click();
    await expect(monBox).toBeChecked();

    await page.getByLabel('Day', { exact: true }).selectOption('tue');
    const tueBox = page.locator('.entry-card', { hasText: 'Tue Work' }).getByRole('checkbox', { name: 'Mark complete' });
    await tueBox.click();
    await expect(tueBox).toBeChecked();

    await page.getByRole('link', { name: 'History' }).click();
    const statValues = page.locator('.history-page .stat .value');
    await expect(statValues.nth(0)).toHaveText('2'); // Current streak
    await expect(statValues.nth(1)).toHaveText('2'); // Longest streak
    await expect(statValues.nth(2)).toHaveText('2'); // Consistent days

    // Case 2: Simulate stale stored meta ({ currentStreak: 0, longestStreak: 2, totalConsistentDays: 2 }) and reload -> recalculates to 2 on initial load
    await page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('study-planner', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').put({
            key: 'streaks',
            value: { currentStreak: 0, longestStreak: 2, totalConsistentDays: 2 },
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });
    await page.reload();
    await expect(statValues.nth(0)).toHaveText('2');
    await expect(statValues.nth(1)).toHaveText('2');
    await expect(statValues.nth(2)).toHaveText('2');

    // Case 3: Complete Wed (today) -> Current = 3, Longest = 3, Consistent = 3
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByLabel('Day', { exact: true }).selectOption('wed');
    const wedBox = page.locator('.entry-card', { hasText: 'Wed Work' }).getByRole('checkbox', { name: 'Mark complete' });
    await wedBox.click();
    await expect(wedBox).toBeChecked();

    await page.getByRole('link', { name: 'History' }).click();
    await expect(statValues.nth(0)).toHaveText('3');
    await expect(statValues.nth(1)).toHaveText('3');
    await expect(statValues.nth(2)).toHaveText('3');

    // Case 4: Reopen Tue Work (missed planned day between Mon and Wed) -> Current = 1 (Wed only), Longest = 1, Consistent = 2
    await page.getByRole('link', { name: 'Tasks' }).click();
    await page.locator('.task-card', { hasText: 'Tue Work' }).getByRole('button', { name: 'Reopen' }).click();
    await expect(page.locator('.task-card', { hasText: 'Tue Work' })).toContainText('Active');

    await page.getByRole('link', { name: 'History' }).click();
    await expect(statValues.nth(0)).toHaveText('1'); // Tue planned & missed breaks streak before Wed
    await expect(statValues.nth(1)).toHaveText('1'); // Longest consecutive calendar days remains 1
    await expect(statValues.nth(2)).toHaveText('2'); // Mon + Wed = 2 consistent days
  });

  test('current streak spans across a rest day (0 planned items)', async ({ page }) => {
    await page.addInitScript(() => {
      const OrigDate = window.Date;
      const base = new OrigDate('2026-12-16T12:00:00').getTime(); // Wednesday
      window.Date = class extends OrigDate {
        constructor(...args) {
          if (args.length === 0) {
            super(base + Math.floor(performance.now()));
          } else {
            super(...args);
          }
        }
        static now() {
          return base + Math.floor(performance.now());
        }
      };
    });

    // Week: Mon 2h, Tue 0h (rest day), Wed 2h
    await page.goto('/#/planner');
    await page.getByLabel('Monday', { exact: true }).fill('2');
    await page.getByLabel('Tuesday', { exact: true }).fill('0');
    await page.getByLabel('Wednesday', { exact: true }).fill('2');
    await page.getByLabel('Thursday', { exact: true }).fill('0');
    await page.getByLabel('Friday', { exact: true }).fill('0');
    await page.getByLabel('Saturday', { exact: true }).fill('0');
    await page.getByLabel('Sunday', { exact: true }).fill('0');
    await page.getByRole('button', { name: 'Create week' }).click();

    await page.getByRole('link', { name: 'Tasks' }).click();
    for (const name of ['Mon Task', 'Wed Task']) {
      await page.getByRole('button', { name: '+ New task' }).click();
      await page.getByLabel('Task name').fill(name);
      await page.getByLabel('Hours').fill('2');
      await page.getByLabel('Minutes').fill('0');
      await page.getByRole('button', { name: 'Create task' }).click();
    }

    await page.getByRole('link', { name: 'Weekly Planner' }).click();
    await page.getByRole('button', { name: 'Generate weekly plan' }).click();

    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByLabel('Day', { exact: true }).selectOption('mon');
    const monBox = page.locator('.entry-card', { hasText: 'Mon Task' }).getByRole('checkbox', { name: 'Mark complete' });
    await monBox.click();
    await expect(monBox).toBeChecked();

    await page.getByLabel('Day', { exact: true }).selectOption('wed');
    const wedBox = page.locator('.entry-card', { hasText: 'Wed Task' }).getByRole('checkbox', { name: 'Mark complete' });
    await wedBox.click();
    await expect(wedBox).toBeChecked();

    await page.getByRole('link', { name: 'History' }).click();
    const statValues = page.locator('.history-page .stat .value');
    await expect(statValues.nth(0)).toHaveText('2'); // Mon + Wed across Tue rest day
    await expect(statValues.nth(1)).toHaveText('1'); // Longest consecutive calendar days remains 1
    await expect(statValues.nth(2)).toHaveText('2'); // Mon + Wed = 2 consistent days
  });
});
