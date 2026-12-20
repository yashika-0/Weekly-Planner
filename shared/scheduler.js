import { DAYS } from './dates.js';

// Below this, a leftover sliver of capacity on a day is treated
// as unusable for an auto-split chunk rather than being handed
// a token amount of the task.
const AUTO_SPLIT_MIN_MINUTES = 15;

function miniTaskMinutes(task) {
  if (!task.miniTasks || task.miniTasks.length === 0) {
    return [];
  }

  const explicitTotal = task.miniTasks.reduce(
    (sum, mt) => sum + (Number(mt.estimatedMinutes) || 0),
    0
  );

  const unspecified = task.miniTasks.filter(
    (mt) => !(Number(mt.estimatedMinutes) > 0)
  );

  const remaining = Math.max(
    0,
    (Number(task.estimatedMinutes) || 0) - explicitTotal
  );

  const fallback =
    unspecified.length > 0
      ? Math.floor(remaining / unspecified.length)
      : 0;

  return task.miniTasks.map((mt) => ({
    ...mt,
    minutes:
      Number(mt.estimatedMinutes) > 0
        ? Number(mt.estimatedMinutes)
        : fallback,
  }));
}

function orderTasks(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];
  const cyclic = new Set();

  function visit(task) {
    if (visited.has(task.id)) return true;

    if (visiting.has(task.id)) {
      cyclic.add(task.id);
      return false;
    }

    visiting.add(task.id);

    if (task.dependsOn) {
      const dependency = byId.get(task.dependsOn);

      if (dependency) {
        const ok = visit(dependency);

        if (!ok) {
          cyclic.add(task.id);
          visiting.delete(task.id);
          return false;
        }
      }
    }

    visiting.delete(task.id);
    visited.add(task.id);
    ordered.push(task);

    return true;
  }

  for (const task of tasks) {
    visit(task);
  }

  return {
    ordered,
    cyclic,
  };
}

// Orders tasks by deadline (earliest first, no deadline last). The sort is
// stable, so tasks with equal deadlines keep the order they were entered in.
function byDeadline(tasks) {
  const key = (t) => t.deadline || '9999-12-31';

  return [...tasks].sort((a, b) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0
  );
}

// One complete scheduling pass using a single placement policy.
//
//   opts.wholeFirst  true  -> a task goes whole on the first later day it
//                             fits on, before splitting is tried (original
//                             behaviour).
//                    false -> a task goes whole only if it fits on the first
//                             usable day; otherwise it is split, so capacity
//                             is filled from the earliest eligible day.
//   opts.deadlineOrder  process tasks earliest-deadline-first.
//
// Dependency rules (all policies):
//   - a dependent is scheduled only when its prerequisite is FULLY scheduled;
//   - its earliest day is the day the prerequisite FINISHES (same day is
//     allowed, no gap is enforced). Entries within a day are kept in
//     prerequisite-first order.
function schedulePass(week, tasks, opts) {
  const capacities = {};
  const remaining = {};

  for (const day of DAYS) {
    const capacityHours = Number(week.capacities?.[day]) || 0;
    const capacityMinutes = Math.max(0, capacityHours * 60);

    capacities[day] = capacityMinutes;

    const commitments = (week.fixedCommitments || [])
      .filter((commitment) => commitment.day === day)
      .reduce(
      (sum, commitment) =>
        sum +
        (Number(commitment.minutes) ||
          Number(commitment.hours) * 60 ||
          0),
      0
    );

    remaining[day] = Math.max(0, capacityMinutes - commitments);
  }

  const {
    ordered,
    cyclic,
  } = orderTasks(opts.deadlineOrder ? byDeadline(tasks) : tasks);

  const days = {};
  for (const day of DAYS) {
    days[day] = [];
  }

  const taskDay = new Map();
  // Day index of the LAST entry of a task, and whether every minute of it
  // was scheduled. Dependents are gated on these, not on the first chunk.
  const taskEnd = new Map();
  const taskComplete = new Map();
  const unscheduled = [];

  const weekStart = week.startDate;

  function deadlineIndex(task) {
    if (!task.deadline) return DAYS.length - 1;

        const deadline = new Date(`${task.deadline}T00:00:00`);
        const start = new Date(`${weekStart}T00:00:00`);
    const diff =
      Math.floor(
        (deadline.getTime() - start.getTime()) /
          (1000 * 60 * 60 * 24)
      );

    return Math.max(0, Math.min(DAYS.length - 1, diff));
  }

  function dayIndex(day) {
    return DAYS.indexOf(day);
  }

  function dependencyDay(task) {
    if (!task.dependsOn) return -1;
    return taskEnd.has(task.dependsOn)
      ? taskEnd.get(task.dependsOn)
      : -1;
  }

  // Tasks caught in a dependency cycle never reach `ordered`, so report
  // them here (otherwise they would silently disappear from the plan).
  for (const task of tasks) {
    if (cyclic.has(task.id)) {
      unscheduled.push({
        taskId: task.id,
        reason: 'circular-dependency',
        remainingMinutes: Math.max(
          0,
          Number(task.estimatedMinutes) || 0
        ),
      });
    }
  }

  for (const task of ordered) {
    if (cyclic.has(task.id)) {
      unscheduled.push({
        taskId: task.id,
        reason: 'circular-dependency',
        remainingMinutes: Math.max(
          0,
          Number(task.estimatedMinutes) || 0
        ),
      });
      continue;
    }

    if (
      task.dependsOn &&
      tasks.some((t) => t.id === task.dependsOn) &&
      !taskComplete.get(task.dependsOn)
    ) {
      unscheduled.push({
        taskId: task.id,
        reason: 'prerequisite-unscheduled',
        remainingMinutes: Math.max(
          0,
          Number(task.estimatedMinutes) || 0
        ),
      });
      continue;
    }

    const totalMinutes = Math.max(
      0,
      Number(task.estimatedMinutes) || 0
    );

    if (totalMinutes <= 0) {
      continue;
    }

    const deadline = deadlineIndex(task);
    const dependency = dependencyDay(task);

    const earliestDay = Math.max(0, dependency);
    const latestDay = deadline;

    const miniTasks = miniTaskMinutes(task);

    let scheduled = false;

    // First try to place the entire task on one day. With the
    // "fill earliest" policy only the first usable day is considered,
    // so the task is split rather than pushed later in the week.
    let wholeEnd = latestDay;

    if (!opts.wholeFirst) {
      let firstUsable = earliestDay;

      while (
        firstUsable < latestDay &&
        remaining[DAYS[firstUsable]] < AUTO_SPLIT_MIN_MINUTES
      ) {
        firstUsable++;
      }

      wholeEnd = Math.min(firstUsable, latestDay);
    }

    for (
      let i = earliestDay;
      i <= wholeEnd;
      i++
    ) {
      const day = DAYS[i];

      if (remaining[day] >= totalMinutes) {
        days[day].push({
          taskId: task.id,
          minutes: totalMinutes,
          miniTaskIds:
            miniTasks.length > 0
              ? miniTasks.map((mt) => mt.id)
              : undefined,
        });

        remaining[day] -= totalMinutes;
        taskDay.set(task.id, i);
        taskEnd.set(task.id, i);
        taskComplete.set(task.id, true);

        scheduled = true;
        break;
      }
    }

    if (scheduled) continue;

    // If the task has mini-tasks, allow it to be split
    // at mini-task boundaries.
        if (miniTasks.length > 1) {
      let firstScheduledDay = null;
      let lastScheduledDay = null;
      let unfilledMinutes = 0;

      for (const miniTask of miniTasks) {
        const minutes = Math.max(
          0,
          Number(miniTask.minutes) || 0
        );

        if (minutes <= 0) continue;

        // First choice: fit this mini-task whole on a single day.
        let placedWhole = false;

        for (
          let i = earliestDay;
          i <= latestDay;
          i++
        ) {
          const day = DAYS[i];

          if (remaining[day] >= minutes) {
            days[day].push({
              taskId: task.id,
              minutes,
              miniTaskIds: [miniTask.id],
            });

            remaining[day] -= minutes;

            if (firstScheduledDay === null) {
              firstScheduledDay = i;
            }

            lastScheduledDay = Math.max(lastScheduledDay ?? 0, i);

            placedWhole = true;
            break;
          }
        }

        if (placedWhole) continue;

        // It doesn't fit whole on any single day. Rather than
        // dropping it outright, pack it across whatever leftover
        // capacity exists over multiple days (an hour here, nine
        // minutes there) - same idea as the whole-task auto-split
        // fallback below, just applied to one mini-task's slice of
        // the work instead of the full task.
        let miniRemaining = minutes;

        for (
          let i = earliestDay;
          i <= latestDay && miniRemaining > 0;
          i++
        ) {
          const day = DAYS[i];
          const available = remaining[day];

          if (available < AUTO_SPLIT_MIN_MINUTES) continue;

          const chunkMinutes = Math.min(available, miniRemaining);

          days[day].push({
            taskId: task.id,
            minutes: chunkMinutes,
            miniTaskIds: [miniTask.id],
          });

          remaining[day] -= chunkMinutes;
          miniRemaining -= chunkMinutes;

          if (firstScheduledDay === null) {
            firstScheduledDay = i;
          }

          lastScheduledDay = Math.max(lastScheduledDay ?? 0, i);
        }

        if (miniRemaining > 0) {
          unfilledMinutes += miniRemaining;
        }
      }

      if (firstScheduledDay !== null) {
        taskDay.set(task.id, firstScheduledDay);
        taskEnd.set(task.id, lastScheduledDay);
      }

      taskComplete.set(
        task.id,
        firstScheduledDay !== null && unfilledMinutes === 0
      );

      if (unfilledMinutes > 0) {
        unscheduled.push({
          taskId: task.id,
          reason:
            firstScheduledDay !== null
              ? 'insufficient-capacity-partial'
              : 'insufficient-capacity',
          remainingMinutes: unfilledMinutes,
        });
      }

      continue;
    }

        // Either this task has no mini-tasks to split on, or only
    // one (which gives no useful boundary). Rather than dropping
    // the whole task when it can't fit in a single sitting,
    // automatically split it across whatever days between now
    // and its deadline still have room, one session per day.
    {
      let remainingTaskMinutes = totalMinutes;
      const chunks = [];

      for (
        let i = earliestDay;
        i <= latestDay && remainingTaskMinutes > 0;
        i++
      ) {
        const day = DAYS[i];
        const available = remaining[day];

        if (available < AUTO_SPLIT_MIN_MINUTES) continue;

        const chunkMinutes = Math.min(
          available,
          remainingTaskMinutes
        );

        chunks.push({ dayIndex: i, minutes: chunkMinutes });
        remaining[day] -= chunkMinutes;
        remainingTaskMinutes -= chunkMinutes;
      }

            if (chunks.length > 0) {
        chunks.forEach((chunk, idx) => {
          const day = DAYS[chunk.dayIndex];

          days[day].push({
            taskId: task.id,
            minutes: chunk.minutes,
            // Same as the whole-block case above: if this task
            // has any mini-tasks, each session stays completable
            // through them (toggleMiniTask), consistent with how
            // the task would behave if it had fit in one sitting.
            // Only a task with zero mini-tasks falls back to the
            // plain per-day completion checkbox.
            miniTaskIds:
              miniTasks.length > 0
                ? miniTasks.map((mt) => mt.id)
                : undefined,
            // Informational only - lets the UI show "Session 1
            // of 2" etc. so it's clear why the task appears on
            // more than one day.
            autoSplit: {
              part: idx + 1,
              total: chunks.length,
              final: idx === chunks.length - 1,
            },
          });
        });

        taskDay.set(task.id, chunks[0].dayIndex);
        taskEnd.set(
          task.id,
          chunks[chunks.length - 1].dayIndex
        );
        taskComplete.set(task.id, remainingTaskMinutes === 0);

        if (remainingTaskMinutes > 0) {
          unscheduled.push({
            taskId: task.id,
            reason: 'insufficient-capacity-partial',
            remainingMinutes: remainingTaskMinutes,
          });
        }

        continue;
      }
    }

    unscheduled.push({
      taskId: task.id,
      reason: 'insufficient-capacity',
      remainingMinutes: totalMinutes,
    });
  }

  const totalCapacityMinutes = DAYS.reduce(
    (sum, day) => sum + capacities[day],
    0
  );

  const committedMinutes = DAYS.reduce(
    (sum, day) => {
      const commitmentMinutes = (week.fixedCommitments || [])
        .filter((commitment) => commitment.day === day)
        .reduce(
        (daySum, commitment) =>
          daySum +
          (Number(commitment.minutes) ||
            Number(commitment.hours) * 60 ||
            0),
        0
      );

      return sum + commitmentMinutes;
    },
    0
  );

  const availableMinutes = Math.max(
    0,
    totalCapacityMinutes - committedMinutes
  );

  const requiredMinutes = tasks.reduce(
    (sum, task) =>
      sum + Math.max(0, Number(task.estimatedMinutes) || 0),
    0
  );

  const scheduledMinutes = DAYS.reduce(
    (sum, day) =>
      sum +
      days[day].reduce(
        (daySum, entry) =>
          daySum + (Number(entry.minutes) || 0),
        0
      ),
    0
  );

  const overCapacityMinutes = Math.max(
    0,
    requiredMinutes - availableMinutes
  );

  const unscheduledMinutes = unscheduled.reduce(
    (sum, u) => sum + (u.remainingMinutes || 0),
    0
  );

  return {
    days,

    stats: {
      totalCapacityMinutes,
      committedMinutes,
      availableMinutes,
      requiredMinutes,
      scheduledMinutes,

      // Time that could not be placed (sum of the unscheduled list).
      unscheduledMinutes,

      // WeeklyPlanner.jsx expects this exact property.
      overCapacityMinutes,

      // Keep the old property as an alias so any
      // existing code using it will not immediately break.
      overCapacity: overCapacityMinutes,
    },

    unscheduled,
  };
}
// Public entry point. Runs the placement policies below and keeps the
// schedule that places the most work. Ties go to the earlier policy, so a
// week that already fits completely is scheduled exactly as before.
export function generateSchedule(week, tasks) {
  const policies = [
    { wholeFirst: true, deadlineOrder: false },
    { wholeFirst: false, deadlineOrder: false },
    { wholeFirst: true, deadlineOrder: true },
    { wholeFirst: false, deadlineOrder: true },
  ];

  let best = null;

  for (const policy of policies) {
    const result = schedulePass(week, tasks, policy);

    if (
      !best ||
      result.stats.scheduledMinutes > best.stats.scheduledMinutes
    ) {
      best = result;
    }

    if (best.unscheduled.length === 0) break;
  }

  return best;
}
