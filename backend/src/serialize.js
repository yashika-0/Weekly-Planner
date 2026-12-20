import { DAYS, dateForDay } from '../../shared/dates.js';

// Database rows -> the exact object shapes the React app already uses.
// Ids are always strings (the frontend compares them with === and reads
// them back from <select> values).
const sid = (v) => (v === null || v === undefined ? null : String(v));
const ms = (v) => (v ? Date.parse(String(v).replace(' ', 'T') + 'Z') : null);

export const serializeFolder = (r) => ({ id: sid(r.id), name: r.name });

export function serializeTask(r, minis = []) {
  return {
    id: sid(r.id),
    name: r.name,
    estimatedMinutes: r.estimated_minutes,
    deadline: r.deadline || null,
    folderId: sid(r.folder_id),
    dependsOn: sid(r.depends_on_task_id),
    miniTasks: minis.map((m) => ({
      id: sid(m.id),
      name: m.name,
      estimatedMinutes: m.estimated_minutes,
    })),
    weekId: sid(r.week_id),
    carriedFrom: sid(r.carried_from_week_id),
    status: r.status,
    createdAt: ms(r.created_at),
  };
}

export const serializeCommitment = (r) => ({
  id: sid(r.id),
  day: r.day,
  name: r.name,
  hours: r.minutes / 60,
});

export function serializeWeek(r, commitments = []) {
  return {
    id: sid(r.id),
    startDate: r.start_date,
    capacities: r.capacities,
    fixedCommitments: commitments.map(serializeCommitment),
    schedule: r.schedule ?? null,
    status: r.status,
    createdAt: ms(r.created_at),
  };
}

// Seven records per week, assembled from completion rows (same shape the
// IndexedDB dailyRecords store had).
export function buildDailyRecords(week, completionRows) {
  return DAYS.map((day) => {
    const rows = completionRows.filter((c) => c.day === day);
    return {
      id: `${week.id}_${day}`,
      weekId: week.id,
      day,
      date: dateForDay(week.startDate, day),
      completedTaskIds: rows.filter((c) => c.kind === 'task').map((c) => sid(c.task_id)),
      completedMiniTaskIds: rows.filter((c) => c.kind === 'mini_task').map((c) => sid(c.mini_task_id)),
      completedCommitmentIds: rows.filter((c) => c.kind === 'commitment').map((c) => sid(c.commitment_id)),
    };
  });
}

export function serializeReport(r) {
  return {
    id: sid(r.id),
    weekId: sid(r.week_id),
    startDate: r.start_date,
    ...r.payload,
    closedAt: ms(r.closed_at),
  };
}
