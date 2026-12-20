import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, isoDate, mondayOf } from '../../shared/dates.js';
import { setup, teardown, newUser } from './helpers.js';

let c;
before(async () => { c = await setup(); });
after(teardown);

const DAYS = ['mon','tue','wed','thu','fri','sat','sun'];
const caps = (n) => Object.fromEntries(DAYS.map((d) => [d, n]));
const api = (u) => ({
  post: (p, b) => c.http.post(`/api${p}`).set(u.auth).send(b ?? {}),
  put: (p, b) => c.http.put(`/api${p}`).set(u.auth).send(b),
  get: (p) => c.http.get(`/api${p}`).set(u.auth),
});
const today = isoDate(new Date());
const thisMonday = isoDate(mondayOf(new Date()));
const staleMonday = isoDate(addDays(mondayOf(new Date()), -14));

async function seedWeek(a, startDate) {
  const w = (await a.post('/weeks', { startDate, capacities: { ...caps(3), sat: 5 }, fixedCommitments: [{ day: 'mon', name: 'Class', hours: 1 }] })).body.data;
  const A = (await a.post('/tasks', { name: 'A', estimatedMinutes: 60, weekId: w.id })).body.data;
  const B = (await a.post('/tasks', { name: 'B', estimatedMinutes: 60, weekId: w.id, dependsOn: A.id })).body.data;
  const C = (await a.post('/tasks', { name: 'C', estimatedMinutes: 60, weekId: w.id })).body.data;
  const plan = (await a.post(`/weeks/${w.id}/generate-plan`)).body.data.schedule;
  const dayOf = (t) => DAYS.find((d) => plan.days[d].some((e) => e.taskId === t.id));
  await a.put(`/weeks/${w.id}/days/${dayOf(C)}/tasks/${C.id}`, { done: true }); // C done, A and B unfinished
  return { w, A, B, C };
}

test('close week: stores the report, carries chosen tasks, rejects a second close', async () => {
  const u = await newUser(c.http); const a = api(u);
  const { w, A, B, C } = await seedWeek(a, thisMonday);
  const res = await a.post(`/weeks/${w.id}/close`, { carryTaskIds: [A.id, B.id] });
  assert.equal(res.status, 200);
  const boot = (await a.get('/bootstrap')).body.data;
  assert.equal(boot.weeks[0].status, 'closed');
  assert.equal(boot.weeklyReports.length, 1);
  const rep = boot.weeklyReports[0];
  assert.equal(rep.weekId, w.id);
  assert.equal(rep.overall.totalItems, 3);
  assert.equal(rep.overall.completedItems, 1);
  assert.deepEqual(rep.completedTaskIds, [C.id]);
  assert.deepEqual(rep.incompleteTaskIds.sort(), [A.id, B.id].sort());
  const tA = boot.tasks.find((t) => t.id === A.id);
  assert.equal(tA.weekId, null);
  assert.equal(tA.carriedFrom, w.id);
  assert.equal(boot.tasks.find((t) => t.id === B.id).dependsOn, A.id);
  assert.equal((await a.post(`/weeks/${w.id}/close`)).status, 409);
  // a new week can now be created
  assert.equal((await a.post('/weeks', { startDate: thisMonday, capacities: caps(2) })).status, 201);
});

test('rollover: stale week is closed, current week created, unfinished tasks and dependencies carried', async () => {
  const u = await newUser(c.http); const a = api(u);
  const { w, A, B, C } = await seedWeek(a, staleMonday);
  const r = await a.post('/weeks/rollover', { today });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.changed, true);
  const boot = (await a.get('/bootstrap')).body.data;
  const active = boot.weeks.filter((x) => x.status === 'active');
  assert.equal(active.length, 1);
  assert.equal(active[0].startDate, thisMonday);
  assert.deepEqual(active[0].capacities, { ...caps(3), sat: 5 }); // copied from the old week
  assert.equal(boot.weeks.find((x) => x.id === w.id).status, 'closed');
  assert.equal(boot.weeklyReports.length, 1);
  const by = (id) => boot.tasks.find((t) => t.id === id);
  assert.equal(by(A.id).weekId, active[0].id);
  assert.equal(by(B.id).weekId, active[0].id);
  assert.equal(by(B.id).dependsOn, A.id);
  assert.equal(by(A.id).carriedFrom, w.id); // same as the browser: carriedFrom points at the old week
  assert.equal(by(C.id).weekId, w.id);      // finished task stays in the old week
  assert.equal(by(C.id).status, 'done');
  // old week data untouched
  assert.ok(boot.weeks.find((x) => x.id === w.id).schedule);
  assert.equal(boot.dailyRecords.filter((x) => x.weekId === w.id).length, 7);
  // idempotent
  assert.equal((await a.post('/weeks/rollover', { today })).body.data.changed, false);
  assert.equal((await a.get('/bootstrap')).body.data.weeks.length, 2);
});

test('rollover: concurrent calls never create duplicates', async () => {
  const u = await newUser(c.http); const a = api(u);
  await seedWeek(a, staleMonday);
  const results = await Promise.all([1, 2, 3].map(() => a.post('/weeks/rollover', { today })));
  assert.ok(results.every((r) => r.status === 200));
  const weeks = (await a.get('/bootstrap')).body.data.weeks;
  assert.equal(weeks.filter((w) => w.startDate === thisMonday).length, 1);
  assert.equal(weeks.filter((w) => w.status === 'active').length, 1);
});

test('rollover: reuses an existing active record for the current week; leaves a current week alone', async () => {
  const u = await newUser(c.http); const a = api(u);
  const w = (await a.post('/weeks', { startDate: thisMonday, capacities: caps(2) })).body.data;
  assert.equal((await a.post('/weeks/rollover', { today })).body.data.changed, false);
  assert.equal((await a.get('/bootstrap')).body.data.weeks[0].id, w.id);
});

test('rollover: rejects an implausible date', async () => {
  const u = await newUser(c.http); const a = api(u);
  assert.equal((await a.post('/weeks/rollover', { today: '2001-01-01' })).status, 400);
  assert.equal((await a.post('/weeks/rollover', { today: 'nope' })).status, 400);
});

test('streaks endpoint matches bootstrap', async () => {
  const u = await newUser(c.http); const a = api(u);
  await seedWeek(a, thisMonday);
  const boot = (await a.get(`/bootstrap?today=${today}`)).body.data;
  const s = (await a.get(`/streaks?today=${today}`)).body.data;
  assert.deepEqual(s, boot.streaks);
  assert.ok(s.totalConsistentDays >= 1);
});
