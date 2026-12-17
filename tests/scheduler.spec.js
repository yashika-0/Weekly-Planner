// Scheduler regression tests. Pure logic - no browser is used.
// Run: npx playwright test tests/scheduler.spec.js
import { test, expect } from '@playwright/test';
import { generateSchedule } from '../src/utils/scheduler';
import { DAYS } from '../src/utils/dates';

const task = (id, hours, dependsOn = null, extra = {}) => ({
  id,
  name: id,
  estimatedMinutes: Math.round(hours * 60),
  dependsOn,
  miniTasks: [],
  deadline: null,
  ...extra,
});

const week = (caps, fixedCommitments = []) => ({
  startDate: '2026-12-14', // Monday
  capacities: Object.fromEntries(DAYS.map((d, i) => [d, caps[i]])),
  fixedCommitments,
});

const entriesOf = (s, id) =>
  DAYS.flatMap((d, i) =>
    s.days[d].filter((e) => e.taskId === id).map((e) => ({ ...e, i }))
  );
const minutesOf = (s, id) =>
  entriesOf(s, id).reduce((a, e) => a + e.minutes, 0);
const firstDay = (s, id) => Math.min(...entriesOf(s, id).map((e) => e.i));
const lastDay = (s, id) => Math.max(...entriesOf(s, id).map((e) => e.i));
const unsched = (s, id) => s.unscheduled.find((u) => u.taskId === id);

// Checks every rule the scheduler must always obey.
function expectValid(w, tasks, s) {
  DAYS.forEach((d, i) => {
    const used = s.days[d].reduce((a, e) => a + e.minutes, 0);
    const commit = (w.fixedCommitments || [])
      .filter((c) => c.day === d)
      .reduce((a, c) => a + (Number(c.minutes) || Number(c.hours) * 60 || 0), 0);
    expect(used, `capacity on ${d}`).toBeLessThanOrEqual(
      Math.max(0, w.capacities[d] * 60 - commit)
    );
  });

  for (const t of tasks) {
    const placed = minutesOf(s, t.id);
    const u = unsched(s, t.id);
    // scheduled + reported remainder always equals the task's duration
    expect(placed + (u ? u.remainingMinutes : 0), `${t.id} accounting`).toBe(
      t.estimatedMinutes
    );

    if (t.deadline && placed > 0) {
      const dl = Math.max(
        0,
        Math.min(6, Math.floor((new Date(`${t.deadline}T00:00:00`) - new Date(`${w.startDate}T00:00:00`)) / 864e5))
      );
      expect(lastDay(s, t.id), `${t.id} deadline`).toBeLessThanOrEqual(dl);
    }

    if (t.dependsOn && placed > 0) {
      const pre = tasks.find((x) => x.id === t.dependsOn);
      if (pre) {
        expect(unsched(s, pre.id), `${t.id} prereq fully scheduled`).toBeUndefined();
        expect(firstDay(s, t.id), `${t.id} not before prereq finishes`).toBeGreaterThanOrEqual(
          lastDay(s, pre.id)
        );
      }
    }
  }

  const total = s.unscheduled.reduce((a, u) => a + u.remainingMinutes, 0);
  expect(s.stats.unscheduledMinutes).toBe(total);
  expect(s.stats.requiredMinutes - s.stats.scheduledMinutes).toBe(total);
}

test.describe('scheduler: original 26-hour CS50P scenario', () => {
  const caps = [4, 4, 4, 2, 2, 6, 4]; // 26h
  const chain = () => [
    task('W2', 3.5),
    task('W3', 3.5, 'W2'),
    task('W4', 3.5, 'W3'),
    task('W5', 3, 'W4'),
    task('W6', 9, 'W5'),
  ]; // 22.5h of work

  test('schedules everything and leaves nothing unscheduled', () => {
    const w = week(caps);
    const tasks = chain();
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(s.unscheduled).toEqual([]);
    expect(s.stats.scheduledMinutes).toBe(22.5 * 60);
  });

  test('Thursday and Friday capacity is used', () => {
    const s = generateSchedule(week(caps), chain());
    const used = (d) => s.days[d].reduce((a, e) => a + e.minutes, 0);
    expect(used('thu')).toBeGreaterThan(0);
    expect(used('fri')).toBeGreaterThan(0);
  });

  test('chain order is respected', () => {
    const s = generateSchedule(week(caps), chain());
    const ids = ['W2', 'W3', 'W4', 'W5', 'W6'];
    for (let k = 1; k < ids.length; k++) {
      expect(firstDay(s, ids[k])).toBeGreaterThanOrEqual(lastDay(s, ids[k - 1]));
    }
  });
});

test.describe('scheduler: multiple partially schedulable tasks', () => {
  test('reports the exact remaining minutes of each', () => {
    const w = week([2, 2, 0, 0, 0, 0, 0]); // 4h
    const tasks = [task('A', 3), task('B', 3)]; // 6h needed
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(s.stats.scheduledMinutes).toBe(240);
    expect(s.stats.unscheduledMinutes).toBe(120);
    expect(s.stats.overCapacityMinutes).toBe(120);
  });

  test('partly scheduled prerequisite blocks its dependent', () => {
    const w = week([4, 0, 0, 0, 0, 0, 0]);
    const tasks = [task('A', 6, null, { deadline: '2026-12-14' }), task('B', 1, 'A')];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(unsched(s, 'A').reason).toBe('insufficient-capacity-partial');
    expect(unsched(s, 'A').remainingMinutes).toBe(120);
    expect(unsched(s, 'B').reason).toBe('prerequisite-unscheduled');
    expect(minutesOf(s, 'B')).toBe(0);
  });

  test('an urgent task is not displaced by an earlier-entered relaxed one', () => {
    const w = week([3, 3, 0, 0, 0, 0, 0]);
    const tasks = [
      task('Late', 3),
      task('Urgent', 3, null, { deadline: '2026-12-14' }),
    ];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(s.unscheduled).toEqual([]);
    expect(lastDay(s, 'Urgent')).toBe(0);
  });
});

test.describe('scheduler: multi-day splitting', () => {
  test('a task bigger than any single day is split across days', () => {
    const w = week([2, 2, 2, 2, 2, 2, 2]);
    const tasks = [task('Big', 7)];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(s.unscheduled).toEqual([]);
    const e = entriesOf(s, 'Big');
    expect(e.length).toBe(4);
    expect(e.map((x) => x.autoSplit.part)).toEqual([1, 2, 3, 4]);
    expect(e.every((x) => x.autoSplit.total === 4)).toBe(true);
  });

  test('slivers under 15 minutes are not handed out', () => {
    const w = week([0.1, 2, 0, 0, 0, 0, 0]);
    const s = generateSchedule(w, [task('T', 1)]);
    expect(s.days.mon).toEqual([]);
    expect(minutesOf(s, 'T')).toBe(60);
  });

  test('fixed commitments reduce usable capacity', () => {
    const w = week([4, 0, 0, 0, 0, 0, 0], [{ id: 'c', day: 'mon', minutes: 90 }]);
    const tasks = [task('T', 4)];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(minutesOf(s, 'T')).toBe(150);
    expect(unsched(s, 'T').remainingMinutes).toBe(90);
  });

  test('a task that fits on one day stays whole, with no session badge', () => {
    const s = generateSchedule(week([4, 4, 4, 4, 4, 4, 4]), [task('T', 2)]);
    const e = entriesOf(s, 'T');
    expect(e.length).toBe(1);
    expect(e[0].autoSplit).toBeUndefined();
  });
});

test.describe('scheduler: dependencies', () => {
  test('dependent may share the prerequisite\'s day, listed after it', () => {
    const w = week([4, 0, 0, 0, 0, 0, 0]);
    const tasks = [task('B', 1, 'A'), task('A', 2)]; // entered dependent-first
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(s.unscheduled).toEqual([]);
    expect(firstDay(s, 'A')).toBe(0);
    expect(firstDay(s, 'B')).toBe(0);
    expect(s.days.mon.map((e) => e.taskId)).toEqual(['A', 'B']);
  });

  test('dependent starts on the day the split prerequisite finishes', () => {
    const w = week([2, 2, 2, 0, 0, 0, 0]);
    const tasks = [task('A', 3), task('B', 1, 'A')];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(lastDay(s, 'A')).toBe(1);
    expect(firstDay(s, 'B')).toBe(1); // same day A finishes, not Monday, no gap
    expect(s.unscheduled).toEqual([]);
  });

  test('dependent is never scheduled before the prerequisite ends (fragment case)', () => {
    // 10-minute Monday sliver is skipped for A, so A ends later than it starts.
    const w = week([1 / 6, 1, 1, 0, 0, 0, 0]);
    const tasks = [task('A', 1.5), task('B', 0.25, 'A')];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
  });

  test('a completed/removed prerequisite (not in the list) does not block', () => {
    const w = week([2, 0, 0, 0, 0, 0, 0]);
    const s = generateSchedule(w, [task('B', 1, 'gone')]);
    expect(s.unscheduled).toEqual([]);
  });

  test('circular dependencies are reported, not scheduled', () => {
    const w = week([4, 4, 4, 4, 4, 4, 4]);
    const s = generateSchedule(w, [task('A', 1, 'B'), task('B', 1, 'A')]);
    expect(s.unscheduled.map((u) => u.reason)).toEqual([
      'circular-dependency',
      'circular-dependency',
    ]);
  });
});

test.describe('scheduler: mini-tasks', () => {
  test('mini-task task splits at boundaries and reports remainder', () => {
    const minis = [
      { id: 'm1', name: 'm1', estimatedMinutes: 60 },
      { id: 'm2', name: 'm2', estimatedMinutes: 60 },
      { id: 'm3', name: 'm3', estimatedMinutes: 60 },
    ];
    const w = week([1, 1, 0, 0, 0, 0, 0]);
    const tasks = [task('T', 3, null, { miniTasks: minis })];
    const s = generateSchedule(w, tasks);
    expectValid(w, tasks, s);
    expect(unsched(s, 'T').remainingMinutes).toBe(60);
  });
});

test.describe('scheduler: randomized invariants', () => {
  test('300 random weeks never break a capacity, deadline, dependency or accounting rule', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const pick = (a) => a[Math.floor(rnd() * a.length)];

    for (let k = 0; k < 300; k++) {
      const w = week(Array.from({ length: 7 }, () => pick([0, 1, 2, 2, 3, 4, 6])));
      const n = 2 + Math.floor(rnd() * 6);
      const tasks = [];
      for (let i = 0; i < n; i++) {
        tasks.push(
          task(`t${i}`, pick([0.5, 1, 2, 3, 3.5, 5, 9]), i && rnd() < 0.7 ? `t${i - 1}` : null, {
            deadline: rnd() < 0.2 ? pick(['2026-12-15', '2026-12-17', '2026-12-19']) : null,
          })
        );
      }
      expectValid(w, tasks, generateSchedule(w, tasks));
    }
  });
});
