import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateSchedule } from '../../shared/scheduler.js';
import { setup, teardown, newUser } from './helpers.js';

let c;
before(async () => { c = await setup(); });
after(teardown);

const caps = (arr) => Object.fromEntries(['mon','tue','wed','thu','fri','sat','sun'].map((d, i) => [d, arr[i]]));
const api = (u) => ({
  post: (p, b) => c.http.post(`/api${p}`).set(u.auth).send(b),
  put: (p, b) => c.http.put(`/api${p}`).set(u.auth).send(b),
  get: (p) => c.http.get(`/api${p}`).set(u.auth),
  del: (p) => c.http.delete(`/api${p}`).set(u.auth),
});
const mkWeek = async (a, capArr = [4, 4, 4, 4, 4, 7, 7], extra = {}) =>
  (await a.post('/weeks', { startDate: '2026-12-14', capacities: caps(capArr), ...extra })).body.data;

test('tasks: create with mini-tasks, edit keeps ids of unchanged mini-tasks, delete', async () => {
  const u = await newUser(c.http); const a = api(u);
  const t = (await a.post('/tasks', { name: 'Read', estimatedMinutes: 90, miniTasks: [{ name: 'ch1' }, { name: 'ch2' }] })).body.data;
  assert.equal(typeof t.id, 'string');
  assert.equal(t.miniTasks.length, 2);
  assert.equal(t.status, 'active');
  const keep = t.miniTasks[0];
  const upd = (await a.put(`/tasks/${t.id}`, { miniTasks: [{ id: keep.id, name: 'ch1' }, { name: 'ch3' }] })).body.data;
  assert.equal(upd.miniTasks[0].id, keep.id);
  assert.equal(upd.miniTasks.map((m) => m.name).join(), 'ch1,ch3');
  assert.notEqual(upd.miniTasks[1].id, t.miniTasks[1].id);
  assert.equal((await a.put(`/tasks/${t.id}`, { status: 'done' })).body.data.status, 'active'); // has mini-tasks
  assert.equal((await a.del(`/tasks/${t.id}`)).status, 200);
  assert.equal((await a.del(`/tasks/${t.id}`)).status, 404);
});

test('tasks: validation', async () => {
  const u = await newUser(c.http); const a = api(u);
  assert.equal((await a.post('/tasks', { name: '', estimatedMinutes: 30 })).status, 400);
  assert.equal((await a.post('/tasks', { name: 'x', estimatedMinutes: 0 })).status, 400);
  assert.equal((await a.post('/tasks', { name: 'x', estimatedMinutes: 30, deadline: 'nope' })).status, 400);
  assert.equal((await a.put('/tasks/abc', { name: 'x' })).status, 400);
});

test('dependencies: self, cycle and missing prerequisite are rejected; delete clears dependents', async () => {
  const u = await newUser(c.http); const a = api(u);
  const A = (await a.post('/tasks', { name: 'A', estimatedMinutes: 60 })).body.data;
  const B = (await a.post('/tasks', { name: 'B', estimatedMinutes: 60, dependsOn: A.id })).body.data;
  assert.equal(B.dependsOn, A.id);
  assert.equal((await a.put(`/tasks/${A.id}`, { dependsOn: A.id })).status, 422);
  assert.equal((await a.put(`/tasks/${A.id}`, { dependsOn: B.id })).status, 422);
  assert.equal((await a.post('/tasks', { name: 'C', estimatedMinutes: 60, dependsOn: '999999999' })).status, 422);
  await a.del(`/tasks/${A.id}`);
  const after = (await a.get('/tasks')).body.data.find((t) => t.id === B.id);
  assert.equal(after.dependsOn, null);
});

test('weeks: only one active week; commitments round-trip as hours', async () => {
  const u = await newUser(c.http); const a = api(u);
  const w = await mkWeek(a, undefined, { fixedCommitments: [{ day: 'mon', name: 'Class', hours: 1.5 }] });
  assert.equal(w.status, 'active');
  assert.equal(w.fixedCommitments[0].hours, 1.5);
  assert.equal(w.capacities.sat, 7);
  const second = await a.post('/weeks', { startDate: '2026-12-21', capacities: caps([1, 1, 1, 1, 1, 1, 1]) });
  assert.equal(second.status, 409);
  const up = (await a.put(`/weeks/${w.id}`, { capacities: { ...w.capacities, mon: 2 }, fixedCommitments: [{ ...w.fixedCommitments[0], hours: 2 }, { day: 'tue', name: 'Lab', hours: 1 }] })).body.data;
  assert.equal(up.capacities.mon, 2);
  assert.equal(up.fixedCommitments.length, 2);
  assert.equal(up.fixedCommitments[0].id, w.fixedCommitments[0].id); // id preserved
  assert.equal((await a.put(`/weeks/${w.id}`, { fixedCommitments: [] })).body.data.fixedCommitments.length, 0);
  assert.equal((await a.post('/weeks', { startDate: 'bad', capacities: caps([1,1,1,1,1,1,1]) })).status, 400);
});

test('generate-plan: the original 26h CS50P chain is fully scheduled and equals the shared scheduler', async () => {
  const u = await newUser(c.http); const a = api(u);
  const w = await mkWeek(a, [4, 4, 4, 2, 2, 6, 4]);
  let prev = null; const created = [];
  for (const [n, h] of [['W2', 3.5], ['W3', 3.5], ['W4', 3.5], ['W5', 3], ['W6', 9]]) {
    const t = (await a.post('/tasks', { name: n, estimatedMinutes: h * 60, dependsOn: prev, weekId: w.id })).body.data;
    created.push(t); prev = t.id;
  }
  const planned = (await a.post(`/weeks/${w.id}/generate-plan`, {})).body.data;
  assert.deepEqual(planned.schedule.unscheduled, []);
  assert.equal(planned.schedule.stats.scheduledMinutes, 22.5 * 60);
  const expected = generateSchedule(
    { startDate: w.startDate, capacities: w.capacities, fixedCommitments: [] },
    (await a.get('/tasks')).body.data
  );
  assert.deepEqual(planned.schedule, JSON.parse(JSON.stringify(expected)));
});

test('completions: split task is done only when every session is ticked; reopen clears ticks', async () => {
  const u = await newUser(c.http); const a = api(u);
  const w = await mkWeek(a, [2, 2, 2, 0, 0, 0, 0]);
  const t = (await a.post('/tasks', { name: 'Big', estimatedMinutes: 300, weekId: w.id })).body.data;
  const plan = (await a.post(`/weeks/${w.id}/generate-plan`, {})).body.data.schedule;
  const days = ['mon','tue','wed'].filter((d) => plan.days[d].some((e) => e.taskId === t.id));
  assert.equal(days.length, 3);
  for (const d of days.slice(0, 2)) {
    const r = await a.put(`/weeks/${w.id}/days/${d}/tasks/${t.id}`, { done: true });
    assert.equal(r.body.data.status, 'active');
  }
  assert.equal((await a.put(`/weeks/${w.id}/days/${days[2]}/tasks/${t.id}`, { done: true })).body.data.status, 'done');
  // idempotent
  assert.equal((await a.put(`/weeks/${w.id}/days/${days[2]}/tasks/${t.id}`, { done: true })).body.data.status, 'done');
  let boot = (await a.get('/bootstrap?today=2026-12-16')).body.data;
  assert.equal(boot.dailyRecords.length, 7);
  assert.equal(boot.dailyRecords.find((r) => r.day === 'mon').completedTaskIds[0], t.id);
  assert.equal((await a.post(`/tasks/${t.id}/reopen`, {})).body.data.status, 'active');
  boot = (await a.get('/bootstrap')).body.data;
  assert.ok(boot.dailyRecords.every((r) => r.completedTaskIds.length === 0));
  assert.equal((await a.put(`/weeks/${w.id}/days/${days[0]}/tasks/${t.id}`, { done: false })).body.data.status, 'active');
});

test('completions: mini-tasks complete their task; commitments tick', async () => {
  const u = await newUser(c.http); const a = api(u);
  const w = await mkWeek(a, undefined, { fixedCommitments: [{ day: 'mon', name: 'Class', hours: 1 }] });
  const t = (await a.post('/tasks', { name: 'M', estimatedMinutes: 60, weekId: w.id, miniTasks: [{ name: 'a' }, { name: 'b' }] })).body.data;
  const [m1, m2] = t.miniTasks;
  assert.equal((await a.put(`/weeks/${w.id}/days/mon/mini-tasks/${m1.id}`, { done: true })).body.data.status, 'active');
  assert.equal((await a.put(`/weeks/${w.id}/days/tue/mini-tasks/${m2.id}`, { done: true })).body.data.status, 'done');
  assert.equal((await a.put(`/weeks/${w.id}/days/tue/mini-tasks/${m2.id}`, { done: false })).body.data.status, 'active');
  const cid = w.fixedCommitments[0].id;
  assert.equal((await a.put(`/weeks/${w.id}/days/mon/commitments/${cid}`, { done: true })).status, 200);
  const rec = (await a.get('/bootstrap')).body.data.dailyRecords.find((r) => r.day === 'mon');
  assert.deepEqual(rec.completedCommitmentIds, [cid]);
  assert.equal((await a.put(`/weeks/${w.id}/days/xyz/tasks/${t.id}`, { done: true })).status, 400);
});

test('bootstrap: shapes the frontend expects', async () => {
  const u = await newUser(c.http); const a = api(u);
  const empty = (await a.get('/bootstrap')).body.data;
  assert.deepEqual(Object.keys(empty).sort(), ['dailyRecords', 'folders', 'streaks', 'tasks', 'weeklyReports', 'weeks']);
  assert.deepEqual(empty.streaks, { currentStreak: 0, longestStreak: 0, totalConsistentDays: 0 });
  await a.post('/folders', { name: 'CS' });
  assert.equal((await a.post('/folders', { name: 'CS' })).status, 409);
  assert.equal((await a.get('/bootstrap')).body.data.folders[0].name, 'CS');
});
