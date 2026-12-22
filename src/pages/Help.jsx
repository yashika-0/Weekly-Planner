import React from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../components/PageHeader';

const SECTIONS = [
  { id: 'workflow', label: 'Getting started' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'planner', label: 'Weekly Planner' },
  { id: 'today', label: "Today's workload" },
  { id: 'reports', label: 'History & reports' },
  { id: 'settings', label: 'Settings' },
];

export default function Help() {
  return (
    <section className="help-page">
      <PageHeader
        title="Help & Guide"
        description="How to plan your week and track your progress."
      />

      <nav className="help-toc" aria-label="On this page">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              const el = document.getElementById(s.id);
              el?.scrollIntoView({ block: 'start' });
              el?.focus({ preventScroll: true });
            }}
          >
            {s.label}
          </button>
        ))}
      </nav>

      <div className="card-stack help-stack">
        <section className="card" id="workflow" tabIndex={-1} aria-labelledby="help-workflow">
          <h2 id="help-workflow">Getting started</h2>
          <p>The usual weekly routine has five steps:</p>
          <ol className="help-steps">
            <li>
              <strong>Add your tasks</strong> on the <Link to="/tasks">Tasks</Link> page
              with a time estimate and, if you have one, a deadline.
            </li>
            <li>
              <strong>Set up the week</strong> in the{' '}
              <Link to="/planner">Weekly Planner</Link>: how many hours you can study each
              day, plus anything already fixed in your calendar.
            </li>
            <li>
              <strong>Generate the plan.</strong> StudyPlanner spreads your tasks across
              the days that have room.
            </li>
            <li>
              <strong>Work from <Link to="/today">Today</Link>.</strong> Tick things off as
              you finish them.
            </li>
            <li>
              <strong>Review the week</strong> in the{' '}
              <Link to="/report">Weekly Report</Link>, then close it. A new week starts
              automatically each Monday.
            </li>
          </ol>
        </section>

        <section className="card" id="dashboard" tabIndex={-1} aria-labelledby="help-dashboard">
          <h2 id="help-dashboard">Dashboard</h2>
          <p>A quick look at how the current week is going.</p>
          <ul className="help-list">
            <li><strong>Weekly completion</strong> shows the share of planned items you have finished.</li>
            <li><strong>Completed / planned time</strong> compares the time you have finished with the time planned.</li>
            <li><strong>Seven-day overview</strong> shows progress for each day of the week.</li>
            <li>
              <strong>Streaks.</strong> A day counts when you complete at least one item.
              Your current streak breaks if a past day that had work planned has nothing
              completed. Today, and days with nothing planned, never break it.
              The current streak counts up to today, so items you finish ahead of time
              raise your consistent days and longest streak now, and your current
              streak once that day arrives.
            </li>
          </ul>
        </section>

        <section className="card" id="planner" tabIndex={-1} aria-labelledby="help-planner">
          <h2 id="help-planner">Weekly Planner</h2>

          <h3>Creating tasks</h3>
          <p>
            Tasks are created on the <Link to="/tasks">Tasks</Link> page. Give each one a
            name and an estimated time (hours and minutes). You can also set:
          </p>
          <ul className="help-list">
            <li><strong>Deadline</strong>: the task will not be scheduled after this day.</li>
            <li><strong>Folder</strong>: to group related tasks.</li>
            <li><strong>Mini-tasks</strong>: one per line. Each becomes its own checkbox on the Today page.</li>
            <li><strong>Add this task to the current week</strong>: only tasks in the week are scheduled.</li>
          </ul>

          <h3>Daily capacity</h3>
          <p>
            Enter the hours you can study on each day. Use 0 for a day you are not
            available. If you set the week up midway, choose <em>Customize days</em> to
            leave out the days that have passed.
          </p>

          <h3>Fixed commitments</h3>
          <p>
            Add classes, contests or anything else already fixed, with a day and number
            of hours. They use up capacity first, so tasks are only planned into the time
            that remains.
          </p>

          <h3>Dependencies</h3>
          <p>
            If one task must be done before another, choose <em>Depends on</em> when
            creating the dependent task.
          </p>
          <ul className="help-list">
            <li>A dependent task is only scheduled once its prerequisite is fully scheduled.</li>
            <li>It can start on the day the prerequisite finishes, including the same day.</li>
            <li>If the prerequisite does not fully fit, the dependent task is listed as unscheduled.</li>
            <li>The app plans the order; you finish prerequisites yourself.</li>
          </ul>

          <h3>How scheduling works</h3>
          <ul className="help-list">
            <li>Tasks go into days that have free time, never beyond a day's capacity and never past their deadline.</li>
            <li>A task too long for one day is split into sessions across several days (for example “Session 1 of 3”).</li>
            <li>The planner tries different arrangements and keeps the one that fits the most work.</li>
            <li>If there is not enough time, a notice shows how much is over and an <em>Unscheduled</em> list shows what did not fit and how long is left.</li>
            <li>After adding, editing or finishing tasks, choose <strong>Regenerate plan</strong> to refresh the schedule.</li>
          </ul>
        </section>

        <section className="card" id="today" tabIndex={-1} aria-labelledby="help-today">
          <h2 id="help-today">Today's workload</h2>
          <ul className="help-list">
            <li>The <Link to="/today">Today</Link> page lists what is planned for the day, with fixed commitments and the total time at the top. Use the day selector to look at other days.</li>
            <li>
              <strong>Task order.</strong> When tasks depend on each other, they are
              listed in order with prerequisites first, marked <em>Step 1, Step 2…</em>
              with a note such as “Do this after…”.
            </li>
            <li><strong>Completing.</strong> Tick a task's checkbox, or each mini-task, when you finish. Split tasks are ticked one session at a time.</li>
            <li><strong>Reopening.</strong> Untick a checkbox to undo it. On the Tasks page, a finished task has a <em>Reopen</em> button.</li>
            <li>Use <em>Get today's feedback</em> for a short message based on your progress.</li>
          </ul>
        </section>

        <section className="card" id="reports" tabIndex={-1} aria-labelledby="help-reports">
          <h2 id="help-reports">History & reports</h2>
          <ul className="help-list">
            <li>
              The <Link to="/report">Weekly Report</Link> shows daily performance for the
              current week and lists incomplete items. Pick any you want to carry into
              the next week, then choose <strong>Close week</strong>.
            </li>
            <li>
              <Link to="/history">History</Link> keeps a report for every closed week
              (items completed and percentage), along with your streaks and consistent days.
            </li>
            <li>
              If you forget to close a week, StudyPlanner closes it for you on a later
              visit, saves its report and carries unfinished tasks into the current week.
              Nothing is deleted.
            </li>
          </ul>
        </section>

        <section className="card" id="settings" tabIndex={-1} aria-labelledby="help-settings">
          <h2 id="help-settings">Settings</h2>
          <ul className="help-list">
            <li><strong>Appearance</strong>: choose Light, Dark or System (follows your device).</li>
            <li><strong>Storage</strong>: your data is kept in this browser only. <em>Refresh Local Data</em> reloads it from storage.</li>
          </ul>
          <p className="muted">
            There is no account or cloud sync, so clearing this browser's site data
            removes your planner.
          </p>
        </section>
      </div>
    </section>
  );
}
