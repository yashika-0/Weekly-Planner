// Read helpers. EVERY query is filtered by user_id.
import {
  serializeFolder,
  serializeTask,
  serializeWeek,
  serializeReport,
  buildDailyRecords,
} from '../serialize.js';

const group = (rows, key) => {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r[key])) m.set(r[key], []);
    m.get(r[key]).push(r);
  }
  return m;
};

export async function loadTasks(db, userId, { weekId, ids } = {}) {
  let sql = 'SELECT * FROM tasks WHERE user_id = ?';
  const params = [userId];
  if (weekId !== undefined) {
    sql += ' AND week_id <=> ?';
    params.push(weekId);
  }
  if (ids) {
    if (ids.length === 0) return [];
    sql += ` AND id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }
  const [tasks] = await db.query(sql + ' ORDER BY id', params);
  if (tasks.length === 0) return [];
  const [minis] = await db.query(
    `SELECT * FROM mini_tasks WHERE user_id = ? AND task_id IN (${tasks.map(() => '?').join(',')}) ORDER BY task_id, position`,
    [userId, ...tasks.map((t) => t.id)]
  );
  const byTask = group(minis, 'task_id');
  return tasks.map((t) => serializeTask(t, byTask.get(t.id) || []));
}

export async function loadTask(db, userId, taskId) {
  const [t] = await loadTasks(db, userId, { ids: [taskId] });
  return t || null;
}

export async function loadWeeks(db, userId, { ids } = {}) {
  let sql = 'SELECT * FROM weeks WHERE user_id = ?';
  const params = [userId];
  if (ids) {
    if (ids.length === 0) return [];
    sql += ` AND id IN (${ids.map(() => '?').join(',')})`;
    params.push(...ids);
  }
  const [weeks] = await db.query(sql + ' ORDER BY start_date, id', params);
  if (weeks.length === 0) return [];
  const [commits] = await db.query(
    'SELECT * FROM commitments WHERE user_id = ? ORDER BY id',
    [userId]
  );
  const byWeek = group(commits, 'week_id');
  return weeks.map((w) => serializeWeek(w, byWeek.get(w.id) || []));
}

export async function loadWeek(db, userId, weekId) {
  const [w] = await loadWeeks(db, userId, { ids: [weekId] });
  return w || null;
}

export async function loadFolders(db, userId) {
  const [rows] = await db.query('SELECT * FROM folders WHERE user_id = ? ORDER BY id', [userId]);
  return rows.map(serializeFolder);
}

export async function loadDailyRecords(db, userId, weeks) {
  if (weeks.length === 0) return [];
  const [rows] = await db.query('SELECT * FROM completions WHERE user_id = ?', [userId]);
  const byWeek = group(rows, 'week_id');
  return weeks.flatMap((w) => buildDailyRecords(w, byWeek.get(Number(w.id)) || []));
}

export async function loadReports(db, userId) {
  const [rows] = await db.query(
    'SELECT * FROM weekly_reports WHERE user_id = ? ORDER BY start_date DESC, id DESC',
    [userId]
  );
  return rows.map(serializeReport);
}

// Parse a 'YYYY-MM-DD' client date as a local-midnight Date.
export const localDate = (iso) => new Date(`${iso}T00:00:00`);
