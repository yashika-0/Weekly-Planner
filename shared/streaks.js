import { isoDate } from './dates.js';
import { dayCompletion } from './completion.js';

export const DEFAULT_STREAKS = {
  currentStreak: 0,
  longestStreak: 0,
  totalConsistentDays: 0,
};

// Streak rules (unchanged from the original AppContext implementation):
// a day counts when at least one actionable item was completed. The
// current streak is broken only by a past *planned* day with nothing
// completed; today and unplanned days never break it.
// `today` is injectable so the server can use the user's local date.
export function computeStreaksData(allWeeks, allTasks, allRecords, today = new Date()) {
  const weeksById = Object.fromEntries(allWeeks.map((w) => [w.id, w]));
  const byId = Object.fromEntries(allTasks.map((t) => [t.id, t]));

  const consistentDates = new Set();
  const plannedDates = new Set();
  let totalConsistent = 0;

  const sortedRecords = [...allRecords].sort((a, b) => a.date.localeCompare(b.date));

  for (const rec of sortedRecords) {
    const week = weeksById[rec.weekId];
    if (!week || !week.schedule) continue;

    const entries = week.schedule.days[rec.day] || [];
    const { totalItems, completedItems } = dayCompletion(entries, byId, rec);

    if (totalItems > 0) plannedDates.add(rec.date);
    if (completedItems > 0) {
      consistentDates.add(rec.date);
      totalConsistent += 1;
    }
  }

  const sortedDates = [...consistentDates].sort();
  let longest = 0;
  let run = 0;
  let prev = null;

  for (const d of sortedDates) {
    if (prev) {
      const prevDate = new Date(`${prev}T00:00:00`);
      const curDate = new Date(`${d}T00:00:00`);
      const diff = Math.round((curDate - prevDate) / 86400000);
      run = diff === 1 ? run + 1 : 1;
    } else {
      run = 1;
    }
    longest = Math.max(longest, run);
    prev = d;
  }

  let current = 0;
  const todayDate = new Date(today);
  todayDate.setHours(0, 0, 0, 0);
  const todayIso = isoDate(todayDate);
  const earliestDate = sortedRecords[0]?.date || null;

  if (earliestDate && consistentDates.size > 0) {
    const cursor = new Date(todayDate);
    while (isoDate(cursor) >= earliestDate) {
      const iso = isoDate(cursor);
      if (consistentDates.has(iso)) {
        current += 1;
      } else if (iso !== todayIso && plannedDates.has(iso)) {
        break;
      }
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  return {
    currentStreak: current,
    longestStreak: longest,
    totalConsistentDays: totalConsistent,
  };
}

export function streaksEqual(a, b) {
  return (
    a?.currentStreak === b?.currentStreak &&
    a?.longestStreak === b?.longestStreak &&
    a?.totalConsistentDays === b?.totalConsistentDays
  );
}
