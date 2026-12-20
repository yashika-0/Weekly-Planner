// Close week, rollover (ported 1:1 from AppContext, now transactional).
import { buildWeeklyReport } from '../../../shared/weeklyReport.js';
import { planRollover } from '../../../shared/weekRollover.js';
import { conflict, notFound, badRequest } from '../errors.js';
import { buildDailyRecords } from '../serialize.js';
import { loadTasks, loadWeek, loadWeeks, localDate } from './queries.js';
import { createWeek } from './planner.js';

export async function closeWeek(conn, userId, weekId, carryTaskIds = []) {
  const [locked] = await conn.query('SELECT status FROM weeks WHERE id = ? AND user_id = ? FOR UPDATE', [weekId, userId]);
  if (!locked[0]) throw notFound('Week');
  if (locked[0].status === 'closed') throw conflict('This week is already closed');

  const week = await loadWeek(conn, userId, weekId);
  const tasks = await loadTasks(conn, userId);
  const tasksById = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const [rows] = await conn.query('SELECT * FROM completions WHERE user_id = ? AND week_id = ?', [userId, weekId]);
  const records = buildDailyRecords(week, rows);

  const report = buildWeeklyReport(week, records, tasksById);
  if (report) {
    await conn.query(
      `INSERT INTO weekly_reports (user_id, week_id, start_date, total_items, completed_items, pct, payload)
       VALUES (?,?,?,?,?,?,?)`,
      [userId, weekId, week.startDate, report.overall.totalItems, report.overall.completedItems, report.overall.pct, JSON.stringify(report)]
    );
  }
  await conn.query("UPDATE weeks SET status = 'closed' WHERE id = ? AND user_id = ?", [weekId, userId]);

  for (const id of carryTaskIds) {
    await conn.query(
      "UPDATE tasks SET week_id = NULL, carried_from_week_id = ?, status = 'active' WHERE id = ? AND user_id = ?",
      [weekId, Number(id), userId]
    );
  }
}

// Idempotent: closes stale active weeks (reports kept), reuses or creates the
// current week, and moves unfinished tasks into it. Nothing is deleted.
export async function rollover(conn, userId, today) {
  const serverDay = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const clientDay = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(clientDay) || Math.abs(serverDay - clientDay) > 2 * 86400000) {
    throw badRequest('`today` is not a plausible date');
  }

  // Serialise concurrent rollovers for this user.
  await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

  const weeks = await loadWeeks(conn, userId);
  const tasks = await loadTasks(conn, userId);
  const plan = planRollover(weeks, tasks, localDate(today));
  if (!plan) return { changed: false };

  for (const staleId of plan.staleWeekIds) {
    await closeWeek(conn, userId, staleId, plan.carryByWeek[staleId]);
  }

  const fresh = await loadWeeks(conn, userId);
  let target = fresh.find((w) => w.startDate === plan.startDate && w.status === 'active');
  if (!target && !fresh.some((w) => w.startDate === plan.startDate)) {
    target = await createWeek(conn, userId, {
      startDate: plan.startDate,
      capacities: { ...plan.template.capacities },
      fixedCommitments: [],
    });
  }

  if (target) {
    for (const ids of Object.values(plan.carryByWeek)) {
      for (const id of ids) {
        // carried tasks are re-attached to the new week; dependsOn untouched
        await conn.query(
          "UPDATE tasks SET week_id = ? WHERE id = ? AND user_id = ? AND status <> 'done'",
          [Number(target.id), Number(id), userId]
        );
      }
    }
  }
  return { changed: true, weekId: target ? target.id : null };
}
