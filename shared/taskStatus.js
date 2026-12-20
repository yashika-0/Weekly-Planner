import { DAYS } from './dates.js';

// Task status rules used when a completion changes (same as the original
// toggleMiniTask / toggleTaskDone logic in AppContext).

// A task with mini-tasks is done when every mini-task is ticked somewhere
// in the week. `completedMiniIds`: Set of ticked mini-task ids in that week.
export function miniTasksAllDone(task, completedMiniIds) {
  return task.miniTasks.every((mt) => completedMiniIds.has(mt.id));
}

// A plain task is done when every day it is scheduled on is ticked.
// `tickedDays`: Set of day keys on which the task is ticked.
// With no schedule (or a single day) a tick means done.
export function plainTaskDone(schedule, taskId, tickedDays) {
  const scheduledDays = schedule
    ? DAYS.filter((d) => (schedule.days[d] || []).some((e) => e.taskId === taskId))
    : [];
  if (scheduledDays.length > 1) {
    return scheduledDays.every((d) => tickedDays.has(d));
  }
  return tickedDays.size > 0;
}
