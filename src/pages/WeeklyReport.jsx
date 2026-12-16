import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { DAY_LABELS, formatMinutes } from '../utils/dates';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import EmptyState from '../components/EmptyState';
import ProgressBar from '../components/ProgressBar';

export default function WeeklyReport() {
  const {
    activeWeek,
    weeks,
    tasksById,
    buildWeeklyReportData,
    closeWeek,
  } = useApp();

  const [selectedCarry, setSelectedCarry] = useState([]);
  const [closed, setClosed] = useState(false);

  const report = useMemo(
    () =>
      activeWeek
        ? buildWeeklyReportData(activeWeek)
        : null,
    [activeWeek, buildWeeklyReportData]
  );
if (closed) {
    return (
      <section className="weekly-report-page">
        <PageHeader title="Weekly Report" description="Review your completed week." />

        <div className="card">
          <h3>Week closed</h3>
          <p>
            The report has been saved. Selected incomplete tasks were
            carried forward.
          </p>
        </div>
      </section>
    );
  }
  if (!activeWeek) {
    const latestReport = weeks.find(
      (week) => week.status === 'closed'
    );

    return (
      <section className="weekly-report-page">
        <PageHeader title="Weekly Report" description="Review your completed week." />

        <EmptyState className="card">
          <h3>No active week</h3>
          <p>
            Create a week from the Weekly Planner to generate a report.
          </p>

          {latestReport && (
            <p>
              Your latest closed week started on{' '}
              {latestReport.startDate}.
            </p>
          )}
        </EmptyState>
      </section>
    );
  }

  if (!report) {
    return (
      <section className="weekly-report-page">
        <PageHeader title="Weekly Report" description="Generate a schedule first." />

        <EmptyState className="card">
          <h3>No report available</h3>
          <p>
            Generate the weekly plan before reviewing performance.
          </p>
        </EmptyState>
      </section>
    );
  }

  const toggleCarry = (taskId) => {
    setSelectedCarry((current) =>
      current.includes(taskId)
        ? current.filter((id) => id !== taskId)
        : [...current, taskId]
    );
  };

  const handleCloseWeek = async () => {
    await closeWeek(activeWeek.id, selectedCarry);
    setClosed(true);
  };

  const { overall, dayStats, incompleteTaskIds } = report;

  return (
    <section className="weekly-report-page">
      <PageHeader
        title="Weekly Report"
        description={`Week starting ${activeWeek.startDate}`}
      />

      <div className="card-stack">
          <div className="grid-3">
            <StatTile
              className="stat-accent"
              value={overall.pct === null ? '—' : `${overall.pct}%`}
              label="Completion"
            >
              <ProgressBar pct={overall.pct} label="Weekly completion" />
            </StatTile>
            <StatTile
              value={`${overall.completedItems}/${overall.totalItems}`}
              label="Actionable items"
            />
            <StatTile
              value={formatMinutes(overall.plannedMinutes)}
              label="Planned time"
            />
          </div>

          <div className="card">
            <h2>Daily performance</h2>

            <div className="grid-2">
              {dayStats.map((day) => (
                <div key={day.day} className="day-card">
                  <div className="row-between">
                    <strong>{DAY_LABELS[day.day]}</strong>
                    <span className="mono day-card-pct">
                      {day.pct === null
                        ? '—'
                        : `${day.pct}%`}
                    </span>
                  </div>
                  <ProgressBar pct={day.pct} label={`${DAY_LABELS[day.day]} completion`} />

                  <p>
                    {day.completedItems}/{day.totalItems} actionable
                    items completed
                  </p>

                  <p>
                    {formatMinutes(day.completedMinutes)} completed
                    {' · '}
                    {formatMinutes(day.plannedMinutes)} planned
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h2>Incomplete items</h2>

            {incompleteTaskIds.length === 0 ? (
              <p>No incomplete scheduled tasks.</p>
            ) : (
              <>
                <p>
                  Select the tasks you want to carry into the next week.
                </p>

                {incompleteTaskIds.map((taskId) => {
                  const task = tasksById[taskId];

                  if (!task) return null;

                  return (
                    <label
                      key={taskId}
                      className="check"
                    >
                      <input
                        type="checkbox"
                        checked={selectedCarry.includes(taskId)}
                        onChange={() => toggleCarry(taskId)}
                      />

                      <span>{task.name}</span>
                    </label>
                  );
                })}
              </>
            )}
          </div>

          <div className="card close-card">
            <h2>Close week</h2>
            <p>
              Closing the week saves this report. Only the incomplete
              tasks you select above will be carried forward.
            </p>

            <button
              className="btn btn-primary"
              onClick={handleCloseWeek}
            >
              Close Week
              </button>
          </div>
      </div>
    </section>
  );
}