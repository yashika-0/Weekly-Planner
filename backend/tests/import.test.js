import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown, newUser } from './helpers.js';

let c;
before(async () => { c = await setup(); });
after(teardown);

const DAYS = ['mon','tue','wed','thu','fri','sat','sun'];
const entry = (taskId, minutes, extra = {}) => ({ taskId, minutes, ...extra });

// A snapshot shaped exactly like the app's IndexedDB stores (string ids).
function snapshot() {
  const sched = (days) => ({ days: Object.fromEntries(DAYS.map((d) => [d, days[d] || []])), unscheduled: [{ taskId: 't_b', reason: 'x', remainingMinutes: 30 }], stats: { scheduledMinutes: 120 } });
  return {
    folders: [{ id: 'f1', name: 'CS' }, { id: 'f2', name: 'CS' }],
    weeks: [
      { id: 'w_old', startDate: '2026-09-14', status: 'closed', capacities: { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 2, sun: 2 }, fixedCommitments: [], schedule: sched({ mon: [entry('t_a', 60)] }), createdAt: 1 },
      { id: 'w_new', startDate: '2026-09-21', status: 'active', capacities: { mon: 1.5, tue: 2, wed: 2, thu: 2, fri: 2, sat: 2, sun: 0 }, fixedCommitments: [{ id: 'c1', day: 'mon', name: 'Class', hours: 1 }], schedule: sched({ mon: [entry('t_a', 60), entry('t_m', 30, { miniTaskIds: ['m1'] })], tue: [entry('t_b', 60)] }), createdAt: 2 },
      { id: 'w_dup', startDate: '2026-09-07', status: 'active', capacities: {}, fixedCommitments: [], schedule: null, createdAt: 0 },
    ],
    tasks: [
      { id: 't_a', name: 'A', estimatedMinutes: 60, folderId: 'f1', weekId: 'w_new', dependsOn: null, miniTasks: [], status: 'done', deadline: '2026-09-25' },
      { id: 't_b', name: 'B', estimatedMinutes: 90, folderId: 'f2', weekId: 'w_new', dependsOn: 't_a', miniTasks: [], status: 'active' },
      { id: 't_m', name: 'M', estimatedMinutes: 30, weekId: 'w_new', dependsOn: 'ghost', miniTasks: [{ id: 'm1', name: 'one' }, { id: 'm2', name: 'two' }], status: 'active' },
      { id: 't_x', name: 'Orphan', estimatedMinutes: 20, weekId: 'missing_week', dependsOn: null, miniTasks: [], status: 'active' },
      { id: 't_bad', name: 'Zero', estimatedMinutes: 0, miniTasks: [] },
    ],
    dailyRecords: [
      { id: 'w_new_mon', weekId: 'w_new', day: 'mon', date: '2026-09-21', completedTaskIds: ['t_a'], completedMiniTaskIds: ['m1'], completedCommitmentIds: ['c1'] },
      { id: 'nowhere_mon', weekId: 'nowhere', day: 'mon', completedTaskIds: ['t_a'] },
    ],
    weeklyReports: [
      { id: 'r1', weekId: 'w_old', startDate: '2026-09-14', overall: { totalItems: 2, completedItems: 1, pct: 50 }, dayStats: [], completedTaskIds: ['t_a'], incompleteTaskIds: ['t_b', 'zzz'], consistencyDays: 1, closedAt: 1700000000000 },
      { id: 'r2', weekId: 'unknown', startDate: '2026-01-05', overall: {} },
    ],
  };
}

test('dry run reports counts and warnings and writes nothing', async () => {
  const u = await newUser(c.http);
  const res = await c.http.post('/api/import?dryRun=true').set(u.auth).send({ data: snapshot() });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.dryRun, true);
  const s = res.body.data.summary;
  assert.equal(s.counts.tasks, 4);
  assert.equal(s.counts.folders, 1); // same name merged
  assert.equal(s.counts.weeks, 3);
  assert.ok(s.warnings.length >= 3);
  const boot = (await c.http.get('/api/bootstrap').set(u.auth)).body.data;
  assert.equal(boot.tasks.length + boot.weeks.length + boot.folders.length, 0);
});

test('import: ids are remapped everywhere and nothing dangles', async () => {
  const u = await newUser(c.http);
  const res = await c.http.post('/api/import').set(u.auth).send({ data: snapshot() });
  assert.equal(res.status, 200);
  const boot = (await c.http.get('/api/bootstrap?today=2026-09-23').set(u.auth)).body.data;
  const task = (n) => boot.tasks.find((t) => t.name === n);
  const A = task('A'), B = task('B'), M = task('M');
  assert.notEqual(A.id, 't_a');
  assert.equal(B.dependsOn, A.id);                 // dependency remapped
  assert.equal(M.dependsOn, null);                 // dangling one cleared
  assert.equal(task('Orphan').weekId, null);
  assert.equal(boot.tasks.find((t) => t.name === 'Zero'), undefined);
  assert.equal(A.folderId, B.folderId);            // merged folder
  assert.equal(A.status, 'done');
  assert.equal(A.deadline, '2026-09-25');
  const active = boot.weeks.filter((w) => w.status === 'active');
  assert.equal(active.length, 1);
  assert.equal(active[0].startDate, '2026-09-21'); // newest active kept
  assert.equal(boot.weeks.find((w) => w.startDate === '2026-09-07').status, 'closed');
  const wk = active[0];
  assert.equal(wk.fixedCommitments[0].hours, 1);
  assert.equal(wk.capacities.mon, 1.5);
  // schedule ids rewritten to the new ids (incl. mini-task ids)
  assert.equal(wk.schedule.days.mon[0].taskId, A.id);
  assert.equal(wk.schedule.days.mon[1].taskId, M.id);
  assert.deepEqual(wk.schedule.days.mon[1].miniTaskIds, [M.miniTasks[0].id]);
  assert.equal(wk.schedule.unscheduled[0].taskId, B.id);
  // completions
  const mon = boot.dailyRecords.find((r) => r.weekId === wk.id && r.day === 'mon');
  assert.deepEqual(mon.completedTaskIds, [A.id]);
  assert.deepEqual(mon.completedMiniTaskIds, [M.miniTasks[0].id]);
  assert.deepEqual(mon.completedCommitmentIds, [wk.fixedCommitments[0].id]);
  // reports
  assert.equal(boot.weeklyReports.length, 1);
  assert.deepEqual(boot.weeklyReports[0].completedTaskIds, [A.id]);
  assert.deepEqual(boot.weeklyReports[0].incompleteTaskIds, [B.id]); // unknown id dropped
  assert.equal(boot.weeklyReports[0].overall.pct, 50);
  // streaks are recomputed from the imported data
  assert.ok(boot.streaks.totalConsistentDays >= 1);
});

test('import is idempotent and refuses a non-empty account', async () => {
  const u = await newUser(c.http);
  const first = await c.http.post('/api/import').set(u.auth).send({ data: snapshot() });
  assert.equal(first.body.data.alreadyImported, false);
  const again = await c.http.post('/api/import').set(u.auth).send({ data: snapshot() });
  assert.equal(again.body.data.alreadyImported, true);
  const before = (await c.http.get('/api/bootstrap').set(u.auth)).body.data.tasks.length;
  assert.equal(before, 4);
  const changed = snapshot(); changed.folders.push({ id: 'f9', name: 'New' });
  assert.equal((await c.http.post('/api/import').set(u.auth).send({ data: changed })).status, 409);
  assert.equal((await c.http.get('/api/bootstrap').set(u.auth)).body.data.tasks.length, 4);
});

test('import: a second user gets their own independent copy; invalid payload -> 400', async () => {
  const a = await newUser(c.http); const b = await newUser(c.http);
  await c.http.post('/api/import').set(a.auth).send({ data: snapshot() });
  await c.http.post('/api/import').set(b.auth).send({ data: snapshot() });
  const ta = (await c.http.get('/api/tasks').set(a.auth)).body.data.map((t) => t.id);
  const tb = (await c.http.get('/api/tasks').set(b.auth)).body.data.map((t) => t.id);
  assert.equal(ta.filter((id) => tb.includes(id)).length, 0);
  assert.equal((await c.http.post('/api/import').set(a.auth).send({ nope: 1 })).status, 400);
});
