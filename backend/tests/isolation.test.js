import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown, newUser } from './helpers.js';

let c, A, B, ids;
before(async () => {
  c = await setup();
  A = await newUser(c.http, 'alice');
  B = await newUser(c.http, 'bob');
  const mk = (m, p, b) => c.http[m](`/api${p}`).set(A.auth).send(b);
  const caps = Object.fromEntries(['mon','tue','wed','thu','fri','sat','sun'].map((d) => [d, 4]));
  const week = (await mk('post', '/weeks', { startDate: '2026-12-14', capacities: caps, fixedCommitments: [{ day: 'mon', name: 'x', hours: 1 }] })).body.data;
  const folder = (await mk('post', '/folders', { name: 'F' })).body.data;
  const task = (await mk('post', '/tasks', { name: 'T', estimatedMinutes: 60, weekId: week.id, folderId: folder.id, miniTasks: [{ name: 'm' }] })).body.data;
  await mk('post', `/weeks/${week.id}/generate-plan`, {});
  ids = { week: week.id, folder: folder.id, task: task.id, mini: task.miniTasks[0].id, commit: week.fixedCommitments[0].id };
});
after(teardown);

const asB = (m, p, b) => c.http[m](`/api${p}`).set(B.auth).send(b);

test('every route rejects a missing token', async () => {
  for (const [m, p] of [['get', '/bootstrap'], ['get', '/tasks'], ['post', '/tasks'], ['get', '/weeks'], ['get', '/folders'], ['get', '/reports'], ['get', '/streaks']]) {
    assert.equal((await c.http[m](`/api${p}`)).status, 401, `${m} ${p}`);
  }
});

test("user B cannot read or change user A's rows (404)", async () => {
  const cases = [
    ['get', `/weeks/${ids.week}`],
    ['put', `/weeks/${ids.week}`, { capacities: Object.fromEntries(['mon','tue','wed','thu','fri','sat','sun'].map((d) => [d, 0])) }],
    ['post', `/weeks/${ids.week}/generate-plan`, {}],
    ['put', `/tasks/${ids.task}`, { name: 'hacked' }],
    ['delete', `/tasks/${ids.task}`],
    ['post', `/tasks/${ids.task}/reopen`, {}],
    ['put', `/weeks/${ids.week}/days/mon/tasks/${ids.task}`, { done: true }],
    ['put', `/weeks/${ids.week}/days/mon/mini-tasks/${ids.mini}`, { done: true }],
    ['put', `/weeks/${ids.week}/days/mon/commitments/${ids.commit}`, { done: true }],
  ];
  for (const [m, p, b] of cases) {
    const res = await asB(m, p, b);
    assert.equal(res.status, 404, `${m} ${p} -> ${res.status}`);
  }
});

test("user B's listings never contain user A's data", async () => {
  const boot = (await asB('get', '/bootstrap')).body.data;
  assert.deepEqual([boot.weeks.length, boot.tasks.length, boot.folders.length, boot.dailyRecords.length, boot.weeklyReports.length], [0, 0, 0, 0, 0]);
  assert.equal((await asB('get', '/tasks')).body.data.length, 0);
});

test("user B cannot link a new object to user A's rows (422)", async () => {
  assert.equal((await asB('post', '/tasks', { name: 'x', estimatedMinutes: 30, dependsOn: ids.task })).status, 422);
  assert.equal((await asB('post', '/tasks', { name: 'x', estimatedMinutes: 30, folderId: ids.folder })).status, 422);
  assert.equal((await asB('post', '/tasks', { name: 'x', estimatedMinutes: 30, weekId: ids.week })).status, 422);
  const mine = (await asB('post', '/tasks', { name: 'mine', estimatedMinutes: 30 })).body.data;
  assert.equal((await asB('put', `/tasks/${mine.id}`, { dependsOn: ids.task })).status, 422);
});

test('a user_id supplied in the body is ignored', async () => {
  const res = await asB('post', '/tasks', { name: 'spoof', estimatedMinutes: 30, user_id: A.id, userId: A.id });
  assert.equal(res.status, 201);
  const [rows] = await c.pool.query('SELECT user_id FROM tasks WHERE id = ?', [res.body.data.id]);
  assert.equal(String(rows[0].user_id), String(B.id));
});

test("A's data is untouched after B's attempts", async () => {
  const t = (await c.http.get('/api/tasks').set(A.auth)).body.data[0];
  assert.equal(t.name, 'T');
  assert.equal((await c.http.get(`/api/weeks/${ids.week}`).set(A.auth)).status, 200);
});

test('database-level guard: a task cannot reference another user\'s week', async () => {
  await assert.rejects(
    c.pool.query('INSERT INTO tasks (user_id, week_id, name, estimated_minutes) VALUES (?,?,?,?)', [B.id, ids.week, 'x', 10]),
    /foreign key/i
  );
});
