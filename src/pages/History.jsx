import React from 'react';
import { useApp } from '../context/AppContext';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import EmptyState from '../components/EmptyState';

export default function History() {
  const { weeklyReports, streaks } = useApp();

  return (
    <section className="history-page">
      <PageHeader title="History" description="Your previous weekly performance." />

      <div className="grid-3 section-gap">
        <StatTile value={streaks.currentStreak} label="Current streak" />
        <StatTile value={streaks.longestStreak} label="Longest streak" />
        <StatTile value={streaks.totalConsistentDays} label="Consistent days" />
      </div>

      <div className="card">
        <h2>Weekly history</h2>

        {weeklyReports.length === 0 ? (
          <EmptyState>
            <h3>No history yet</h3>
            <p>
              Close your first week to create a historical report.
            </p>
          </EmptyState>
        ) : (
          <div>
            {weeklyReports.map((report) => (
              <div
                key={report.id}
                className="row-between history-row"
              >
                <div>
                  <strong>
                    Week of {report.startDate}
                  </strong>

                  <p>
                    {report.overall.completedItems}/
                    {report.overall.totalItems} actionable items
                  </p>
                </div>

                <strong className="mono history-pct">
                  {report.overall.pct === null
                    ? '—'
                    : `${report.overall.pct}%`}
                </strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
