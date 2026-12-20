import { DAYS } from './dates.js';
import { dayCompletion, weekCompletion } from './completion.js';

// Pure version of the report builder that used to live in AppContext.
// weekRecords: the week's daily records (any order). tasksById: id -> task.
export function buildWeeklyReport(week, weekRecords, tasksById) {
  if (!week || !week.schedule) return null;

  const dayStats = DAYS.map((d) => {
    const rec = weekRecords.find((r) => r.day === d);
    const entries = week.schedule.days[d] || [];
    return { day: d, ...dayCompletion(entries, tasksById, rec) };
  });

  const overall = weekCompletion(dayStats);

  const scheduledTaskIds = new Set(
    DAYS.flatMap((d) => (week.schedule.days[d] || []).map((e) => e.taskId))
  );

  const completedTaskIds = new Set();
  const incompleteTaskIds = [];

  scheduledTaskIds.forEach((taskId) => {
    const task = tasksById[taskId];
    if (!task) return;

    let items;
    let done;

    if (task.miniTasks?.length) {
      items = task.miniTasks.length;
      done = task.miniTasks.filter((mt) =>
        weekRecords.some((r) => (r.completedMiniTaskIds || []).includes(mt.id))
      ).length;
    } else {
      // Each scheduled day of an auto-split task is its own item.
      const scheduledDays = DAYS.filter((d) =>
        (week.schedule.days[d] || []).some((e) => e.taskId === taskId)
      );
      items = scheduledDays.length;
      done = scheduledDays.filter((d) => {
        const rec = weekRecords.find((r) => r.day === d);
        return (rec?.completedTaskIds || []).includes(taskId);
      }).length;
    }

    if (items > 0 && done >= items) completedTaskIds.add(taskId);
    else incompleteTaskIds.push(taskId);
  });

  const consistencyDays = dayStats.filter((d) => d.completedItems > 0).length;

  return {
    dayStats,
    overall,
    completedTaskIds: [...completedTaskIds],
    incompleteTaskIds,
    consistencyDays,
  };
}
