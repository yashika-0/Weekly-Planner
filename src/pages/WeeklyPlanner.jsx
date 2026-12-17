import React, { useEffect, useId, useState } from 'react';
import { useApp } from '../context/AppContext';
import { DAYS, DAY_LABELS, formatMinutes, formatShort, isoDate, mondayOf } from '../utils/dates';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';

function CreateWeekForm() {
  const formId = useId();
  const { createWeek } = useApp();
  const [startDate, setStartDate] = useState(isoDate(mondayOf()));
  const [dayMode, setDayMode] = useState('whole'); // 'whole' | 'custom'
  const [capacities, setCapacities] = useState({ mon: 4, tue: 4, wed: 4, thu: 4, fri: 4, sat: 7, sun: 7 });

  // When switching into "customize" mode, default to whichever
  // days from today onward still fall inside this week - so
  // starting the planner mid-week (say, on a Wednesday) doesn't
  // require manually zeroing out Monday and Tuesday.
  const [availableDays, setAvailableDays] = useState(() => {
    const start = new Date(`${isoDate(mondayOf())}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((today - start) / 86400000);

    if (diffDays < 0 || diffDays > 6) {
      return [...DAYS];
    }

    return DAYS.slice(diffDays);
  });

  function toggleDayMode(mode) {
    setDayMode(mode);
  }

  function toggleAvailableDay(day) {
    setAvailableDays((current) =>
      current.includes(day)
        ? current.filter((d) => d !== day)
        : [...current, day]
    );
  }

  const submit = async (e) => {
    e.preventDefault();

    const finalCapacities =
      dayMode === 'custom'
        ? Object.fromEntries(
            DAYS.map((d) => [
              d,
              availableDays.includes(d)
                ? capacities[d]
                : 0,
            ])
          )
        : capacities;

    await createWeek({
      startDate,
      capacities: finalCapacities,
      fixedCommitments: [],
    });
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3>Set up this week</h3>
      <div className="field">
        <label htmlFor={`${formId}-start-date`}>Week starts (Monday)</label>
        <input id={`${formId}-start-date`} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </div>

      <div className="field" role="group" aria-labelledby={`${formId}-day-mode-label`}>
        <span className="field-label" id={`${formId}-day-mode-label`}>Which days are you planning for?</span>
        <div className="row row-wrap">
          <button
            type="button"
            className={`btn ${dayMode === 'whole' ? 'btn-primary' : ''}`}
            onClick={() => toggleDayMode('whole')}
          >
            Whole week
          </button>
          <button
            type="button"
            className={`btn ${dayMode === 'custom' ? 'btn-primary' : ''}`}
            onClick={() => toggleDayMode('custom')}
          >
            Customize days
          </button>
        </div>
        {dayMode === 'custom' && (
          <p className="field-hint">
            Useful if you're setting this up partway through the
            week - just uncheck the days that have already passed
            or that you don't have available.
          </p>
        )}
      </div>

      {dayMode === 'custom' && (
        <div className="field" role="group" aria-labelledby={`${formId}-available-days-label`}>
          <span className="field-label" id={`${formId}-available-days-label`}>Available days</span>
          <div className="row row-wrap day-options">
            {DAYS.map((d) => (
              <label
                key={d}
                className="check"
              >
                <input
                  type="checkbox"
                  checked={availableDays.includes(d)}
                  onChange={() => toggleAvailableDay(d)}
                />
                <span>{DAY_LABELS[d]}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="field" role="group" aria-labelledby={`${formId}-hours-per-day-label`}>
        <span className="field-label" id={`${formId}-hours-per-day-label`}>Available hours per day</span>
        <div className="day-inputs">
          {DAYS.map((d) => {
            const isAvailable =
              dayMode === 'whole' ||
              availableDays.includes(d);

            return (
              <div key={d} className="day-cell">
                <label htmlFor={`${formId}-cap-${d}`} className="day-cell-label">{DAY_LABELS[d]}</label>
                <input
                  id={`${formId}-cap-${d}`}
                  type="number" min="0" max="24" step="0.5"
                  value={isAvailable ? capacities[d] : 0}
                  disabled={!isAvailable}
                  onChange={(e) => setCapacities((c) => ({ ...c, [d]: Number(e.target.value) }))}
                  onWheel={(e) => e.target.blur()}
                  className="hours-input"
                />
              </div>
            );
          })}
        </div>
      </div>

      <button type="submit" className="btn btn-primary">Create week</button>
    </form>
  );
}

function CommitmentsEditor({ week }) {
  const formId = useId();
  const { updateWeek } = useApp();
  const [name, setName] = useState('');
  const [day, setDay] = useState('mon');
  const [hours, setHours] = useState('');

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim() || !hours) return;
    const commitment = { id: `${Date.now()}`, day, name: name.trim(), hours: Number(hours) };
    await updateWeek(week.id, { fixedCommitments: [...(week.fixedCommitments || []), commitment] });
    setName(''); setHours('');
  };

  const remove = async (id) => {
    await updateWeek(week.id, { fixedCommitments: week.fixedCommitments.filter((c) => c.id !== id) });
  };

  return (
    <div className="card section-gap">
      <h3>Fixed commitments</h3>
      <p>These consume capacity before tasks are scheduled — a contest, a class, anything already fixed.</p>
      {week.fixedCommitments?.length > 0 && (
        <div className="commitment-list">
          {week.fixedCommitments.map((c) => (
            <div key={c.id} className="row-between list-row">
              <span>{c.name} — {DAY_LABELS[c.day]} · {formatMinutes(c.hours * 60)}</span>
              <button className="btn btn-ghost" onClick={() => remove(c.id)}>Remove</button>
            </div>
          ))}
        </div>
      )}
      <form className="row row-wrap commitment-form" onSubmit={add}>
        <label htmlFor={`${formId}-name`} className="sr-only">Commitment name</label>
        <input id={`${formId}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="CodeChef contest" className="grow" />
        <label htmlFor={`${formId}-day`} className="sr-only">Commitment day</label>
        <select id={`${formId}-day`} value={day} onChange={(e) => setDay(e.target.value)}>
          {DAYS.map((d) => <option key={d} value={d}>{DAY_LABELS[d]}</option>)}
        </select>
        <label htmlFor={`${formId}-hours`} className="sr-only">Commitment hours</label>
        <input id={`${formId}-hours`} type="number" min="0" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} onWheel={(e) => e.target.blur()} placeholder="hours" className="hours-input" />
        <button type="submit" className="btn">Add</button>
      </form>
    </div>
  );
}

function ScheduleView({ week, tasksById }) {
  const schedule = week.schedule;

  if (!schedule) {
    return (
      <div className="card">
        <h3>Plan not generated yet</h3>
        <p>
          Add your fixed commitments and tasks, then generate the weekly plan.
        </p>
      </div>
    );
  }

  const { stats, unscheduled } = schedule;
  const over = stats.overCapacityMinutes > 0;
  const commitments = week.fixedCommitments || [];

  return (
    <div>
      {over && (
        <div className="card notice section-gap">
          <h3>
            Your weekly workload exceeds your available capacity.
          </h3>

          <p className="mono">
            Available: {formatMinutes(stats.availableMinutes)} · Required:{' '}
            {formatMinutes(stats.requiredMinutes)} · Over by{' '}
            {formatMinutes(stats.overCapacityMinutes)}
          </p>
        </div>
      )}

      {unscheduled.length > 0 && (
        <div className="card notice section-gap">
          <h3>Unscheduled</h3>

          {unscheduled.map((u) => {
            const task = tasksById[u.taskId];

            if (!task) return null;

            const reason = {
              'insufficient-capacity':
                "didn't fit before its deadline / in remaining capacity",
              'insufficient-capacity-partial':
                'only partially fit — remainder left unscheduled',
              'prerequisite-unscheduled':
                "its prerequisite isn't fully scheduled",
              'circular-dependency':
                'part of a circular dependency',
            }[u.reason] || u.reason;

            return (
              <p
                key={u.taskId}
                className="unsched-line"
              >
                · <strong>{task.name}</strong> — {reason}
                {u.remainingMinutes > 0 &&
                  ` (${formatMinutes(u.remainingMinutes)} unscheduled)`}
              </p>
            );
          })}
        </div>
      )}

      {DAYS.map((d) => {
        const entries = schedule.days[d] || [];

        const dayCommitments = commitments.filter(
          (c) => c.day === d
        );

        const commitmentMinutes = dayCommitments.reduce(
          (sum, c) =>
            sum +
            (Number(c.minutes) ||
              Number(c.hours) * 60 ||
              0),
          0
        );

        const plannedTaskMinutes = entries.reduce(
          (sum, entry) => sum + entry.minutes,
          0
        );

        const totalPlannedMinutes =
          commitmentMinutes + plannedTaskMinutes;

        return (
          <div
            className="card day-plan"
            key={d}
          >
            <div className="row-between">
              <h3>
                {DAY_LABELS[d]}
              </h3>

              <span className="mono workload">
                Total workload: {formatMinutes(totalPlannedMinutes)}
              </span>
            </div>

            {/* Fixed commitments */}
            {dayCommitments.length > 0 && (
              <div className="commit-box">
                <div className="eyebrow">
                  Fixed commitments
                </div>

                {dayCommitments.map((commitment) => {
                  const minutes =
                    Number(commitment.minutes) ||
                    Number(commitment.hours) * 60 ||
                    0;

                  return (
                    <div
                      key={commitment.id}
                      className="row-between commit-line"
                    >
                      <span>
                        {commitment.name}
                      </span>

                      <span className="mono muted">
                        {formatMinutes(minutes)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Scheduled tasks */}
            {entries.length === 0 && dayCommitments.length === 0 && (
              <p className="muted">
                Nothing scheduled.
              </p>
            )}

            {entries.length > 0 && (
              <div className="entry-list">
                {entries.map((entry, i) => {
                  const task = tasksById[entry.taskId];

                  if (!task) return null;

                  return (
                    <div
                      key={i}
                      className="entry"
                    >
                      <div className="row-between">
                        <span>
                          {i + 1}. {task.name}
                        </span>

                        <span className="mono muted">
                          {formatMinutes(entry.minutes)}
                        </span>
                      </div>

                                            {entry.miniTaskIds &&
                        entry.miniTaskIds.length > 0 && (
                          <div className="entry-note">
                            Partial:{' '}
                            {task.miniTasks
                              .filter((mt) =>
                                entry.miniTaskIds.includes(
                                  mt.id
                                )
                              )
                              .map((mt) => mt.name)
                              .join(', ')}
                          </div>
                        )}

                      {task.dependsOn &&
                        tasksById[task.dependsOn] &&
                        tasksById[task.dependsOn].status !== 'done' && (
                          <div className="entry-note">
                            After “{tasksById[task.dependsOn].name}”
                          </div>
                        )}

                      {entry.autoSplit && (
                        <div className="entry-note">
                          Didn't fit in one sitting — session{' '}
                          {entry.autoSplit.part} of{' '}
                          {entry.autoSplit.total}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function WeeklyPlanner() {
  const capacityFormId = useId();
  const { activeWeek, tasks, tasksById, regenerateSchedule, updateWeek } = useApp();
  const [editingCapacity, setEditingCapacity] = useState(false);

  // Remembers the last non-zero hours typed for each day, so
  // unchecking "available" and rechecking it later restores a
  // sensible number instead of always resetting to a default.
  const [rememberedHours, setRememberedHours] = useState(
    () => activeWeek?.capacities || {}
  );

  // Tracked independently from the hours value itself - otherwise
  // clearing the number field to type a new amount (which briefly
  // makes the value 0/empty) would read as "not available" and
  // disable the input before a new number could be typed. The
  // checkbox is the only thing that changes this; typing in the
  // hours field never does.
  const [dayAvailable, setDayAvailable] = useState(() => {
    const init = {};
    DAYS.forEach((d) => {
      init[d] = Number(activeWeek?.capacities?.[d]) > 0;
    });
    return init;
  });

  // Re-sync local capacity editor state only when the active week identity
  // changes (e.g., creating a week without remounting WeeklyPlanner), so
  // legitimate in-place edits to capacities never reset dayAvailable.
  const activeWeekId = activeWeek?.id || null;
  useEffect(() => {
    setEditingCapacity(false);
    setRememberedHours(activeWeek?.capacities || {});
    const init = {};
    DAYS.forEach((d) => {
      init[d] = Number(activeWeek?.capacities?.[d]) > 0;
    });
    setDayAvailable(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWeekId]);


  if (!activeWeek) {
    return (
      <div className="planner-page">
        <PageHeader title="Weekly Planner" />
        <CreateWeekForm />
      </div>
    );
  }

  const weekTasks = tasks.filter((t) => t.weekId === activeWeek.id && t.status !== 'done');

  return (
    <div className="planner-page">
      <PageHeader
        title="Weekly Planner"
        description={`Week of ${formatShort(activeWeek.startDate)} · ${weekTasks.length} tasks in this week's pool`}
      >
        <button className="btn btn-primary" onClick={() => regenerateSchedule(activeWeek.id)}>
          {activeWeek.schedule ? 'Regenerate plan' : 'Generate weekly plan'}
        </button>
      </PageHeader>

      <div className="planner-layout">
      <div className="planner-side">
      <div className="card section-gap">
        <div className="row-between">
          <h3>Daily capacity</h3>
          <button className="btn btn-ghost" onClick={() => setEditingCapacity((v) => !v)}>
            {editingCapacity ? 'Done' : 'Edit'}
          </button>
        </div>
        {!editingCapacity && (
          <p>
            Setting this up partway through the week? Click Edit
            to mark which days are still available.
          </p>
        )}
        {editingCapacity && (
          <p>
            Uncheck a day to mark it unavailable this week -
            handy for days that have already passed, or days you
            know you won't have time.
          </p>
        )}
        <div className="day-inputs">
                    {DAYS.map((d) => {
            const hours = activeWeek.capacities[d];
            const isAvailable = dayAvailable[d];

            return (
              <div key={d} className="day-cell">
                {editingCapacity ? (
                  <>
                    <label htmlFor={`${capacityFormId}-${d}`} className="day-cell-label">{DAY_LABELS[d]}</label>
                    <label className="check check-sm">
                      <input
                        type="checkbox"
                        aria-label={`${DAY_LABELS[d]} available`}
                        checked={isAvailable}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          const nextHours = checked
                            ? (rememberedHours[d] || 4)
                            : 0;

                          setDayAvailable((a) => ({ ...a, [d]: checked }));

                          updateWeek(activeWeek.id, {
                            capacities: {
                              ...activeWeek.capacities,
                              [d]: nextHours,
                            },
                          });
                        }}
                      />
                      <span className="check-label">Available</span>
                    </label>
                    <input
                      id={`${capacityFormId}-${d}`}
                      type="number" min="0" max="24" step="0.5"
                      aria-label={`${DAY_LABELS[d]} available hours`}
                      value={hours}
                      disabled={!isAvailable}
                      onWheel={(e) => e.target.blur()}
                      onChange={(e) => {
                        const value = Number(e.target.value);

                        if (value > 0) {
                          setRememberedHours((r) => ({ ...r, [d]: value }));
                        }

                        // Typing here never touches availability -
                        // only the checkbox does. This lets the
                        // field pass through 0 / empty mid-edit
                        // without disabling itself.
                        updateWeek(activeWeek.id, { capacities: { ...activeWeek.capacities, [d]: value } });
                      }}
                      className="hours-input"
                    />
                  </>
                ) : (
                  <>
                    <span className="day-cell-label">{DAY_LABELS[d]}</span>
                    <span className="mono">{hours}h</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <CommitmentsEditor week={activeWeek} />
      </div>

      <div className="planner-main">
      {weekTasks.length === 0 ? (
        <EmptyState>
          <p>No tasks assigned to this week yet. Add tasks from the Tasks page, or add existing ones there.</p>
        </EmptyState>
      ) : (
        <ScheduleView week={activeWeek} tasksById={tasksById} />
      )}
      </div>
      </div>
    </div>
  );
}
