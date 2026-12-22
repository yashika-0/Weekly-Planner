import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown, newUser } from './helpers.js';

let c;
before(async () => { c = await setup(); });
after(teardown);

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
// Fixed date: Tuesday 22 Dec 2026, week starting Monday 21 Dec.
const TODAY = '2026-12-22';
const EXPECTED_CURRENT = { mon: 1, tue: 1, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 };

async function weekWithOneTaskPerDay(u) {
  const h = (m, p, b) => c.http[m](`/api${p}`).set(u.auth).send(b ?? {});
  const w = (await h('post', '/weeks', { startDate: '2026-12-21', capacities: Object.fromEntries(DAYS.map((d) => [d, 1])), fixedCommitments: [] })).body.data;
  for (const d of DAYS) await h('post', '/tasks', { name: `T ${d}`, estimatedMinutes: 60, weekId: w.id });
  const plan = (await h('post', `/weeks/${w.id}/generate-plan`)).body.data.schedule;
  return { h, w, taskOn: (d) => plan.days[d][0].taskId };
}

for (const day of DAYS) {
  test(`API: completing a task on ${day} (today = Tue 22 Dec) gives current ${EXPECTED_CURRENT[day]}`, async () => {
    const u = await newUser(c.http);
    const { h, w, taskOn } = await weekWithOneTaskPerDay(u);
    assert.equal((await h('put', `/weeks/${w.id}/days/${day}/tasks/${taskOn(day)}`, { done: true })).status, 200);
    const b = (await h('get', `/bootstrap?today=${TODAY}`)).body.data;
    assert.deepEqual(b.streaks, { currentStreak: EXPECTED_CURRENT[day], longestStreak: 1, totalConsistentDays: 1 });
    // The stored date matches the weekday that was ticked.
    const rec = b.dailyRecords.find((r) => r.completedTaskIds.length);
    assert.equal(rec.day, day);
    assert.equal(rec.date, `2026-12-${21 + DAYS.indexOf(day)}`);
  });
}

test('API: a future completion counts for the current streak once its day arrives', async () => {
  const u = await newUser(c.http);
  const { h, w, taskOn } = await weekWithOneTaskPerDay(u);
  for (const d of ['mon', 'tue', 'wed']) await h('put', `/weeks/${w.id}/days/${d}/tasks/${taskOn(d)}`, { done: true });
  const tue = (await h('get', `/bootstrap?today=2026-12-22`)).body.data.streaks;
  assert.deepEqual(tue, { currentStreak: 2, longestStreak: 3, totalConsistentDays: 3 });
  const wed = (await h('get', `/bootstrap?today=2026-12-23`)).body.data.streaks;
  assert.deepEqual(wed, { currentStreak: 3, longestStreak: 3, totalConsistentDays: 3 });
});
