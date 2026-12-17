import React, { useEffect, useState } from 'react';

import { useApp } from '../context/AppContext';

import {
  DAYS,
  DAY_LABELS,
  formatMinutes,
  currentDayKey,
} from '../utils/dates';

import {
  dayCompletion,
} from '../utils/completion';

import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import StatTile from '../components/StatTile';
import ProgressBar from '../components/ProgressBar';

export default function Today() {
  const {
    activeWeek,
    tasksById,
    dailyRecords,
    toggleMiniTask,
    toggleTaskDone,
    toggleCommitmentDone,
    getMotivation,
  } = useApp();

    const defaultDay = currentDayKey();

  const [day, setDay] = useState(defaultDay);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    setDay(defaultDay);
  }, [defaultDay]);

  if (!activeWeek || !activeWeek.schedule) {
    return (
            <div className="today-page">
        <PageHeader title="Today" />

        <EmptyState>
          <p>
            Generate this week's plan first to see today's workload.
          </p>
        </EmptyState>
      </div>
    );
  }

  const record = dailyRecords.find(
    (r) =>
      r.weekId === activeWeek.id &&
      r.day === day
  );

  const entries =
    activeWeek.schedule.days[day] || [];

  const commitments =
    (activeWeek.fixedCommitments || []).filter(
      (c) => c.day === day
    );

  const commitmentMinutes =
    commitments.reduce(
      (sum, c) =>
        sum +
        (Number(c.minutes) ||
          Number(c.hours) * 60 ||
          0),
      0
    );

  const plannedTaskMinutes =
    entries.reduce(
      (sum, entry) =>
        sum + entry.minutes,
      0
    );

  const totalWorkloadMinutes =
    commitmentMinutes +
    plannedTaskMinutes;

  // Dependency sequence for today: prerequisites are listed first.
  const prerequisiteOf = (task) => {
    const pre = task.dependsOn ? tasksById[task.dependsOn] : null;
    return pre && pre.status !== 'done' ? pre : null;
  };

  const hasDependencies = entries.some((entry) => {
    const t = tasksById[entry.taskId];
    return t && prerequisiteOf(t);
  });

  const comp = dayCompletion(
    entries,
    tasksById,
    record
  );

  const requestFeedback = async () => {
    if (comp.pct === null) return;

    const msg =
      await getMotivation(comp.pct);

    setMessage(msg);
  };

  return (
    <div className="today-page">
            <PageHeader title="Today" description="What do I need to do?">
        <select
          value={day}
          aria-label="Day"
          onChange={(e) => {
            setDay(e.target.value);
            setMessage(null);
          }}
        >
          {DAYS.map((d) => (
            <option key={d} value={d}>
              {DAY_LABELS[d]}
            </option>
          ))}
        </select>
      </PageHeader>

      {/* Fixed commitments + total workload */}
            <div className="card section-gap">
        <div className="row-between">
          <h3>Today's workload</h3>

                    <span className="mono muted">
            {formatMinutes(
              totalWorkloadMinutes
            )}
          </span>
        </div>

        {commitments.length > 0 && (
                    <div className="commit-box">
            <div className="eyebrow">
              Fixed commitments
            </div>

            {commitments.map((commitment) => {
              const minutes =
                Number(commitment.minutes) ||
                Number(commitment.hours) * 60 ||
                0;

              const checked =
                record?.completedCommitmentIds?.includes(
                  commitment.id
                ) || false;

              return (
                                <label
                  key={commitment.id}
                  className="row-between commit-check"
                >
                  <span className="row">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        toggleCommitmentDone(
                          activeWeek.id,
                          day,
                          commitment.id
                        )
                      }
                    />

                                        <span className={checked ? 'is-checked' : undefined}>
                      {commitment.name}
                    </span>
                  </span>

                                    <span className="mono muted">
                    {formatMinutes(minutes)}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {hasDependencies && (
          <p className="muted">
            Tasks are listed in dependency order: finish a
            task's prerequisite before starting it.
          </p>
        )}
      </div>

      {/* Task completion stats */}
            <div className="grid-3 section-gap">
        <StatTile
          value={`${comp.completedItems} / ${comp.totalItems}`}
          label="Actionable items"
        />

        <StatTile
          className="stat-accent"
          value={comp.pct === null ? '—' : `${comp.pct}%`}
          label="Completion"
        >
          <ProgressBar pct={comp.pct} label="Completion" />
        </StatTile>

        <StatTile
          value={`${formatMinutes(comp.completedMinutes)} / ${formatMinutes(comp.plannedMinutes)}`}
          label="Time completed / planned"
        />
      </div>

      {/* Scheduled tasks */}
      {entries.length === 0 && (
                <EmptyState>
          <p>
            {commitments.length > 0
              ? `No study tasks scheduled for ${DAY_LABELS[day]}.`
                            : `Nothing scheduled for ${DAY_LABELS[day]}.`}
          </p>
        </EmptyState>
      )}

      {entries.map((entry, i) => {
        const task =
          tasksById[entry.taskId];

        if (!task) return null;

                const relevantMiniTasks =
          entry.miniTaskIds
            ? task.miniTasks.filter(
                (mt) =>
                  entry.miniTaskIds.includes(
                    mt.id
                  )
              )
            : entry.autoSplit
            ? []
            : task.miniTasks;

                      return (
                    <div
            className="card entry-card"
            key={i}
          >
            <div className="row-between">
              <h3>
                {hasDependencies && (
                  <span className="badge badge-inline">
                    Step {i + 1}
                  </span>
                )}{' '}
                {task.name}
                {entry.autoSplit && (
                                    <span className="badge badge-inline">
                    Session {entry.autoSplit.part} of{' '}
                    {entry.autoSplit.total}
                  </span>
                )}
              </h3>

                            <span className="mono muted">
                {formatMinutes(
                  entry.minutes
                )}
              </span>
            </div>

            {prerequisiteOf(task) && (
              <p className="muted">
                {entries.some(
                  (e) => e.taskId === task.dependsOn
                )
                  ? `Do this after “${prerequisiteOf(task).name}” (listed above).`
                  : `Requires “${prerequisiteOf(task).name}” to be finished first.`}
              </p>
            )}

            {entry.autoSplit && (
                            <p>
                This task didn't fit in one sitting, so it's
                split across {entry.autoSplit.total} days.
                Mark each session complete as you finish it.
              </p>
            )}

            {relevantMiniTasks &&
            relevantMiniTasks.length > 0 ? (
              <div>
                {relevantMiniTasks.map(
                  (mt) => {
                    const checked =
                      record?.completedMiniTaskIds?.includes(
                        mt.id
                      ) || false;

                    return (
                                            <label
                        key={mt.id}
                        className="check"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleMiniTask(
                              activeWeek.id,
                              day,
                              task.id,
                              mt.id
                            )
                          }
                        />

                                                <span className={checked ? 'is-checked' : undefined}>
                          {mt.name}
                        </span>
                      </label>
                    );
                  }
                )}
              </div>
              ) : (
                            <label className="check">
                <input
                  type="checkbox"
                  checked={
                    record?.completedTaskIds?.includes(
                      task.id
                    ) || false
                  }
                  onChange={() =>
                    toggleTaskDone(
                      activeWeek.id,
                      day,
                      task.id
                    )
                  }
                />

                <span>
                  Mark complete
                </span>
              </label>
            )}
          </div>
        );
      })}

      {/* Feedback */}
      {entries.length > 0 && (
        <div className="card">
          <button
            className="btn btn-primary"
            onClick={requestFeedback}
          >
            Get today's feedback
          </button>

          {message && (
            <p className={`feedback-text tier-${message.tier}`}>
              "{message.text}"
            </p>
          )}
        </div>
      )}
    </div>
  );
}