import { isoDate, mondayOf } from './dates.js';

// ISO date (YYYY-MM-DD) of the Monday that starts the calendar week
// containing `now`, in the user's local time zone.
export function currentWeekStart(now = new Date()) {
  return isoDate(mondayOf(now));
}

// Decides whether the app is stuck on an old week and what to do about it.
// Pure function: it reads the stored weeks/tasks and returns a plan, it
// never touches the database.
//
// Returns null when nothing needs to happen, otherwise:
//   staleWeekIds : active weeks that started before the current week
//   carryByWeek  : { [staleWeekId]: ids of that week's unfinished tasks }
//   target       : existing ACTIVE record for the current week (reuse), or null
//   template     : the newest stale week (its capacities seed a new week)
//   startDate    : Monday of the current week
export function planRollover(weeks, tasks, now = new Date()) {
  const startDate = currentWeekStart(now);

  const stale = weeks
    .filter((w) => w.status === 'active' && w.startDate < startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  if (stale.length === 0) return null;

  const existing = weeks.filter((w) => w.startDate === startDate);
  const target = existing.find((w) => w.status === 'active') || null;

  // The current week already exists but was closed on purpose: do not
  // create a duplicate record for the same dates or reopen it.
  if (!target && existing.length > 0) return null;

  const carryByWeek = {};
  for (const w of stale) {
    carryByWeek[w.id] = tasks
      .filter((t) => t.weekId === w.id && t.status !== 'done')
      .map((t) => t.id);
  }

  return {
    startDate,
    staleWeekIds: stale.map((w) => w.id),
    carryByWeek,
    target,
    template: stale[stale.length - 1],
  };
}
