import React from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { DAYS, DAY_LABELS, formatMinutes, formatShort, todayDayKey } from '../utils/dates';
import { dayCompletion, weekCompletion } from '../utils/completion';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import ProgressBar from '../components/ProgressBar';
import EmptyState from '../components/EmptyState';

export default function Dashboard() {
  const { activeWeek, dailyRecords, tasksById, streaks } = useApp();

  if (!activeWeek) {
    return (
      <div className="dashboard-page">
        <PageHeader title="Dashboard" />
        <EmptyState>
          <p>No active week yet.</p>
          <Link to="/planner" className="btn btn-primary">Set up this week</Link>
        </EmptyState>
      </div>
    );
  }

  const schedule = activeWeek.schedule;
  const todayKey = todayDayKey(activeWeek.startDate);

  const dayRows = DAYS.map((d) => {
    const rec = dailyRecords.find((r) => r.weekId === activeWeek.id && r.day === d);
    const entries = schedule?.days?.[d] || [];
    const comp = dayCompletion(entries, tasksById, rec);
    return { day: d, ...comp };
  });

  const overall = weekCompletion(dayRows);
  const totalTasksScheduled = new Set(
    DAYS.flatMap((d) => (schedule?.days?.[d] || []).map((e) => e.taskId))
  ).size;

  return (
    <div className="dashboard-page">
      <PageHeader title="Dashboard" description={`Week of ${formatShort(activeWeek.startDate)}`}>
        {todayKey && (
          <Link to="/today" className="btn btn-primary">Open today's workload</Link>
        )}
      </PageHeader>

      <div className="bento">
        <StatTile
          className="span-6 stat-accent"
          value={`${overall.pct ?? '—'}${overall.pct !== null ? '%' : ''}`}
          label="Weekly completion"
        >
          <ProgressBar pct={overall.pct} label="Weekly completion" />
        </StatTile>
        <StatTile className="span-3" value={streaks.currentStreak} label="Current streak (days)" />
        <StatTile className="span-3" value={streaks.longestStreak} label="Longest streak" />
        <StatTile
          className="span-6"
          value={`${formatMinutes(overall.completedMinutes)} / ${formatMinutes(overall.plannedMinutes)}`}
          label="Completed / planned time"
        />
        <StatTile
          className="span-6"
          value={`${overall.completedItems} / ${overall.totalItems}`}
          label={`Actionable items done (${totalTasksScheduled} tasks scheduled)`}
        />
      </div>

      {!schedule && (
        <EmptyState>
          <p>This week doesn't have a generated plan yet.</p>
          <Link to="/planner" className="btn btn-primary">Generate the weekly plan</Link>
        </EmptyState>
      )}

      {schedule && (
        <div className="card">
          <h3>Seven-day overview</h3>
          <ul className="day-list">
            {dayRows.map((row) => (
              <li key={row.day} className="day-row">
                <span className="day-name">
                  {DAY_LABELS[row.day]}
                  {row.day === todayKey && <span className="badge badge-teal">Today</span>}
                </span>
                <ProgressBar pct={row.pct} label={`${DAY_LABELS[row.day]} completion`} />
                <span className="mono day-pct">
                  {row.pct === null ? '—' : `${row.pct}%`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
