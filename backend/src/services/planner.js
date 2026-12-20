// Write operations. Every statement is scoped by user_id, multi-step
// operations run inside a transaction passed in as `conn`.
import { DAYS } from '../../../shared/dates.js';
import { generateSchedule } from '../../../shared/scheduler.js';
import { miniTasksAllDone, plainTaskDone } from '../../../shared/taskStatus.js';
import { HttpError, conflict, notFound, unprocessable } from '../errors.js';
import { loadTask, loadTasks, loadWeek } from './queries.js';

const toId = (v) => (v === null || v === undefined ? null : Number(v));

// ---------- ownership / integrity helpers ----------

async function assertOwned(conn, table, userId, id, label) {
  if (id === null || id === undefined) return;
  const [rows] = await conn.query(`SELECT id FROM ${table} WHERE id = ? AND user_id = ?`, [id, userId]);
  if (!rows[0]) throw unprocessable(`${label} not found`);
}

async function wouldCycle(conn, userId, taskId, dependsOn) {
  const seen = new Set();
  let cur = dependsOn;
  while (cur !== null && cur !== undefined && !seen.has(cur)) {
    if (taskId !== null && Number(cur) === Number(taskId)) return true;
    seen.add(cur);
    const [rows] = await conn.query(
      'SELECT depends_on_task_id AS d FROM tasks WHERE id = ? AND user_id = ?',
      [cur, userId]
    );
    cur = rows[0]?.d ?? null;
  }
  return false;
}

async function validateTaskLinks(conn, userId, taskId, b) {
  await assertOwned(conn, 'folders', userId, toId(b.folderId), 'Folder');
  await assertOwned(conn, 'weeks', userId, toId(b.weekId), 'Week');
  if (b.dependsOn !== null && b.dependsOn !== undefined) {
    const dep = toId(b.dependsOn);
    await assertOwned(conn, 'tasks', userId, dep, 'Prerequisite task');
    if (taskId !== null && dep === Number(taskId)) {
      throw unprocessable('A task cannot depend on itself');
    }
    if (await wouldCycle(conn, userId, taskId, dep)) {
      throw unprocessable('That dependency would create a circular chain');
    }
  }
}

// ---------- folders ----------

export async function createFolder(pool, userId, name) {
  try {
    const [r] = await pool.query('INSERT INTO folders (user_id, name) VALUES (?, ?)', [userId, name]);
    return { id: String(r.insertId), name };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('A folder with that name already exists');
    throw err;
  }
}

// ---------- tasks ----------

async function insertMiniTasks(conn, userId, taskId, minis) {
  let pos = 0;
  for (const m of minis) {
    await conn.query(
      'INSERT INTO mini_tasks (user_id, task_id, name, estimated_minutes, position) VALUES (?,?,?,?,?)',
      [userId, taskId, m.name, m.estimatedMinutes || 0, pos++]
    );
  }
}

export async function createTask(conn, userId, b) {
  await validateTaskLinks(conn, userId, null, b);
  const [r] = await conn.query(
    `INSERT INTO tasks (user_id, folder_id, week_id, depends_on_task_id, name, estimated_minutes, deadline, status)
     VALUES (?,?,?,?,?,?,?, 'active')`,
    [userId, toId(b.folderId), toId(b.weekId), toId(b.dependsOn), b.name, b.estimatedMinutes, b.deadline || null]
  );
  await insertMiniTasks(conn, userId, r.insertId, b.miniTasks || []);
  return loadTask(conn, userId, r.insertId);
}

export async function updateTask(conn, userId, taskId, b) {
  const [rows] = await conn.query('SELECT * FROM tasks WHERE id = ? AND user_id = ? FOR UPDATE', [taskId, userId]);
  const existing = rows[0];
  if (!existing) throw notFound('Task');

  await validateTaskLinks(conn, userId, taskId, b);

  const sets = [];
  const params = [];
  const set = (col, val) => { sets.push(`${col} = ?`); params.push(val); };

  if (b.name !== undefined) set('name', b.name);
  if (b.estimatedMinutes !== undefined) set('estimated_minutes', b.estimatedMinutes);
  if (b.deadline !== undefined) set('deadline', b.deadline || null);
  if (b.folderId !== undefined) set('folder_id', toId(b.folderId));
  if (b.dependsOn !== undefined) set('depends_on_task_id', toId(b.dependsOn));
  if (b.weekId !== undefined) set('week_id', toId(b.weekId));

  // Mini-tasks: entries that carry the id of one of THIS task's mini-tasks
  // keep it (so completion history survives); the rest are new.
  let miniCount;
  if (b.miniTasks !== undefined) {
    const [cur] = await conn.query('SELECT id FROM mini_tasks WHERE task_id = ? AND user_id = ?', [taskId, userId]);
    const owned = new Set(cur.map((m) => String(m.id)));
    const keep = new Set();
    const plan = b.miniTasks.map((m) => {
      const id = m.id && owned.has(String(m.id)) && !keep.has(String(m.id)) ? String(m.id) : null;
      if (id) keep.add(id);
      return { ...m, id };
    });
    for (const id of owned) {
      if (!keep.has(id)) await conn.query('DELETE FROM mini_tasks WHERE id = ? AND user_id = ?', [id, userId]);
    }
    await conn.query('UPDATE mini_tasks SET position = position + 10000 WHERE task_id = ? AND user_id = ?', [taskId, userId]);
    let pos = 0;
    for (const m of plan) {
      if (m.id) {
        await conn.query(
          'UPDATE mini_tasks SET name = ?, estimated_minutes = ?, position = ? WHERE id = ? AND user_id = ?',
          [m.name, m.estimatedMinutes ?? 0, pos++, m.id, userId]
        );
      } else {
        await conn.query(
          'INSERT INTO mini_tasks (user_id, task_id, name, estimated_minutes, position) VALUES (?,?,?,?,?)',
          [userId, taskId, m.name, m.estimatedMinutes || 0, pos++]
        );
      }
    }
    miniCount = plan.length;
  } else {
    const [[c]] = await conn.query('SELECT COUNT(*) AS n FROM mini_tasks WHERE task_id = ? AND user_id = ?', [taskId, userId]);
    miniCount = c.n;
  }

  // A task that has mini-tasks is completed through them, never directly.
  if (b.status !== undefined && !(miniCount > 0 && b.status === 'done')) set('status', b.status);

  if (sets.length) await conn.query(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, [...params, taskId, userId]);
  return loadTask(conn, userId, taskId);
}

export async function deleteTask(pool, userId, taskId) {
  const [r] = await pool.query('DELETE FROM tasks WHERE id = ? AND user_id = ?', [taskId, userId]);
  if (r.affectedRows === 0) throw notFound('Task');
}

export async function reopenTask(conn, userId, taskId) {
  const task = await loadTask(conn, userId, taskId);
  if (!task) throw notFound('Task');
  await conn.query("UPDATE tasks SET status = 'active' WHERE id = ? AND user_id = ?", [taskId, userId]);
  // Clear ticks in every week that is not closed (closed weeks are history).
  const miniIds = task.miniTasks.map((m) => Number(m.id));
  await conn.query(
    `DELETE c FROM completions c JOIN weeks w ON w.id = c.week_id AND w.user_id = c.user_id
     WHERE c.user_id = ? AND w.status <> 'closed'
       AND (c.task_id = ?${miniIds.length ? ` OR c.mini_task_id IN (${miniIds.map(() => '?').join(',')})` : ''})`,
    [userId, taskId, ...miniIds]
  );
  return loadTask(conn, userId, taskId);
}

// ---------- weeks ----------

const toMinutes = (c) => Math.max(1, Math.round(c.hours !== undefined ? c.hours * 60 : c.minutes));

async function replaceCommitments(conn, userId, weekId, list) {
  const [cur] = await conn.query('SELECT id FROM commitments WHERE week_id = ? AND user_id = ?', [weekId, userId]);
  const owned = new Set(cur.map((c) => String(c.id)));
  const keep = new Set();
  for (const c of list) {
    const id = c.id && owned.has(String(c.id)) ? String(c.id) : null;
    if (id) {
      keep.add(id);
      await conn.query('UPDATE commitments SET day = ?, name = ?, minutes = ? WHERE id = ? AND user_id = ?', [c.day, c.name, toMinutes(c), id, userId]);
    }
  }
  for (const id of owned) {
    if (!keep.has(id)) await conn.query('DELETE FROM commitments WHERE id = ? AND user_id = ?', [id, userId]);
  }
  for (const c of list) {
    if (c.id && owned.has(String(c.id))) continue;
    await conn.query('INSERT INTO commitments (user_id, week_id, day, name, minutes) VALUES (?,?,?,?,?)', [userId, weekId, c.day, c.name, toMinutes(c)]);
  }
}

export async function createWeek(conn, userId, b) {
  let id;
  try {
    const [r] = await conn.query(
      "INSERT INTO weeks (user_id, start_date, status, capacities) VALUES (?,?, 'active', ?)",
      [userId, b.startDate, JSON.stringify(b.capacities)]
    );
    id = r.insertId;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('A week is already active. Close it first.');
    throw err;
  }
  await replaceCommitments(conn, userId, id, b.fixedCommitments || []);
  return loadWeek(conn, userId, id);
}

export async function updateWeek(conn, userId, weekId, b) {
  const [rows] = await conn.query('SELECT id FROM weeks WHERE id = ? AND user_id = ? FOR UPDATE', [weekId, userId]);
  if (!rows[0]) throw notFound('Week');
  if (b.capacities !== undefined) {
    await conn.query('UPDATE weeks SET capacities = ? WHERE id = ? AND user_id = ?', [JSON.stringify(b.capacities), weekId, userId]);
  }
  if (b.fixedCommitments !== undefined) await replaceCommitments(conn, userId, weekId, b.fixedCommitments);
  return loadWeek(conn, userId, weekId);
}

// Runs the shared scheduler (same code as the browser) on the week's
// unfinished tasks and stores the result.
export async function generatePlan(conn, userId, weekId) {
  const week = await loadWeek(conn, userId, weekId);
  if (!week) throw notFound('Week');
  const tasks = (await loadTasks(conn, userId, { weekId: String(weekId) })).filter((t) => t.status !== 'done');
  const schedule = generateSchedule(week, tasks);
  await conn.query('UPDATE weeks SET schedule = ? WHERE id = ? AND user_id = ?', [JSON.stringify(schedule), weekId, userId]);
  return loadWeek(conn, userId, weekId);
}

// ---------- completions ----------

async function requireWeek(conn, userId, weekId) {
  const [rows] = await conn.query('SELECT id, schedule FROM weeks WHERE id = ? AND user_id = ? FOR UPDATE', [weekId, userId]);
  if (!rows[0]) throw notFound('Week');
  return rows[0];
}

async function setTick(conn, userId, weekId, day, kind, col, refId, done) {
  if (!DAYS.includes(day)) throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid day');
  if (done) {
    await conn.query(
      `INSERT IGNORE INTO completions (user_id, week_id, day, kind, ${col}) VALUES (?,?,?,?,?)`,
      [userId, weekId, day, kind, refId]
    );
  } else {
    await conn.query(`DELETE FROM completions WHERE user_id = ? AND week_id = ? AND day = ? AND ${col} = ?`, [userId, weekId, day, refId]);
  }
}

export async function setTaskDone(conn, userId, weekId, day, taskId, done) {
  const week = await requireWeek(conn, userId, weekId);
  const task = await loadTask(conn, userId, taskId);
  if (!task) throw notFound('Task');
  if (task.miniTasks.length > 0) return task; // completed through its mini-tasks
  await setTick(conn, userId, weekId, day, 'task', 'task_id', taskId, done);
  const [ticks] = await conn.query('SELECT day FROM completions WHERE user_id = ? AND week_id = ? AND task_id = ?', [userId, weekId, taskId]);
  const isDone = plainTaskDone(week.schedule, String(taskId), new Set(ticks.map((t) => t.day)));
  await conn.query('UPDATE tasks SET status = ? WHERE id = ? AND user_id = ?', [isDone ? 'done' : 'active', taskId, userId]);
  return loadTask(conn, userId, taskId);
}

export async function setMiniTaskDone(conn, userId, weekId, day, miniTaskId, done) {
  await requireWeek(conn, userId, weekId);
  const [m] = await conn.query('SELECT task_id FROM mini_tasks WHERE id = ? AND user_id = ?', [miniTaskId, userId]);
  if (!m[0]) throw notFound('Mini-task');
  const taskId = m[0].task_id;
  await setTick(conn, userId, weekId, day, 'mini_task', 'mini_task_id', miniTaskId, done);
  const task = await loadTask(conn, userId, taskId);
  const [ticks] = await conn.query('SELECT mini_task_id FROM completions WHERE user_id = ? AND week_id = ? AND kind = ?', [userId, weekId, 'mini_task']);
  const all = miniTasksAllDone(task, new Set(ticks.map((t) => String(t.mini_task_id))));
  await conn.query('UPDATE tasks SET status = ? WHERE id = ? AND user_id = ?', [all ? 'done' : 'active', taskId, userId]);
  return loadTask(conn, userId, taskId);
}

export async function setCommitmentDone(conn, userId, weekId, day, commitmentId, done) {
  await requireWeek(conn, userId, weekId);
  const [c] = await conn.query('SELECT id FROM commitments WHERE id = ? AND week_id = ? AND user_id = ?', [commitmentId, weekId, userId]);
  if (!c[0]) throw notFound('Commitment');
  await setTick(conn, userId, weekId, day, 'commitment', 'commitment_id', commitmentId, done);
}
