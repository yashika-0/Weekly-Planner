// Current-streak behaviour for completions on days after "today".
// The current streak counts back from today, so a future-day completion raises
// consistent days and longest streak immediately, but not the current streak
// until that day arrives. Fixed date: Tuesday 22 Dec 2026.
// Run: npx playwright test tests/streaks-future.spec.js
import { test, expect } from '@playwright/test';
import { computeStreaksData } from '../shared/streaks.js';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const WEEK_START = '2026-12-21'; // Monday
// Literal dates, so this spec does not depend on the date helpers under test elsewhere.
const DATES = { mon: '2026-12-21', tue: '2026-12-22', wed: '2026-12-23', thu: '2026-12-24', fri: '2026-12-25', sat: '2026-12-26', sun: '2026-12-27' };
const at = (iso) => new Date(`${iso}T12:00:00`);
const TODAY = at('2026-12-22');

const week = {
  id: 'w',
  startDate: WEEK_START,
  schedule: { days: Object.fromEntries(DAYS.map((d) => [d, [{ taskId: `t_${d}`, minutes: 60 }]])) },
};
const tasks = DAYS.map((d) => ({ id: `t_${d}`, miniTasks: [] }));
const record = (day, done) => ({
  id: `w_${day}`, weekId: 'w', day, date: DATES[day],
  completedTaskIds: done ? [`t_${day}`] : [], completedMiniTaskIds: [], completedCommitmentIds: [],
});
// IndexedDB mode: a record only exists for days that were ticked.
// API mode: a record exists for all 7 days of the week.
const sparse = (doneDays) => DAYS.filter((d) => doneDays.includes(d)).map((d) => record(d, true));
const dense = (doneDays) => DAYS.map((d) => record(d, doneDays.includes(d)));
const run = (records, today = TODAY) => computeStreaksData([week], tasks, records, today);

for (const [mode, build] of [['IndexedDB records', sparse], ['API records', dense]]) {
  test.describe(`${mode}: today is Tuesday 22 Dec 2026`, () => {
    // Only Mon (past) and Tue (today) can raise the current streak.
    for (const [day, expectedCurrent] of [['mon', 1], ['tue', 1], ['wed', 0], ['thu', 0], ['fri', 0], ['sat', 0], ['sun', 0]]) {
      test(`one completion on ${day} -> current ${expectedCurrent}, longest 1, consistent 1`, () => {
        expect(run(build([day]))).toEqual({ currentStreak: expectedCurrent, longestStreak: 1, totalConsistentDays: 1 });
      });
    }

    test('Mon + Tue = 2; adding Wed (future) leaves current at 2 but raises longest and consistent to 3', () => {
      expect(run(build(['mon', 'tue'])).currentStreak).toBe(2);
      expect(run(build(['mon', 'tue', 'wed']))).toEqual({ currentStreak: 2, longestStreak: 3, totalConsistentDays: 3 });
    });

    test('a future completion counts once its day arrives (today = Wed)', () => {
      expect(run(build(['mon', 'tue', 'wed']), at('2026-12-23')).currentStreak).toBe(3);
    });
  });
}
