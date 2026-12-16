import React, { useId, useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatMinutes } from '../utils/dates';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';

function TaskForm({ onClose, task }) {
  const formId = useId();
  const {
    activeWeek,
    folders,
    tasks,
    addTask,
    updateTask,
    addFolder,
  } = useApp();

  const isEditing = Boolean(task);

  const [name, setName] = useState(task?.name || '');
  const [hours, setHours] = useState(
    task ? String(Math.floor(task.estimatedMinutes / 60)) : ''
  );
  const [minutes, setMinutes] = useState(
    task ? String(task.estimatedMinutes % 60) : ''
  );
  const [deadline, setDeadline] = useState(task?.deadline || '');
  const [folderId, setFolderId] = useState(task?.folderId || '');
  const [newFolder, setNewFolder] = useState('');
  const [dependsOn, setDependsOn] = useState(task?.dependsOn || '');
  const [miniTasksText, setMiniTasksText] = useState(
    (task?.miniTasks || []).map((mt) => mt.name).join('\n')
  );
  const [addToWeek, setAddToWeek] = useState(
    task
      ? Boolean(activeWeek) && task.weekId === activeWeek?.id
      : Boolean(activeWeek)
  );
  const [error, setError] = useState('');

  /*
   * Across a semester the same recurring task (e.g. "CS50P",
   * "Assignment Submission") gets created week after week, so the
   * raw task list ends up with many near-duplicate names and the
   * dropdown turns into a wall of look-alike entries. Keep this
   * list down to one entry per distinct name - the most recently
   * created task with that name - so picking a dependency is
   * actually usable.
   */
  const dependencyOptions = (() => {
    const byName = new Map();

    for (const t of tasks) {
      if (t.id === undefined || t.id === task?.id) continue;
      byName.set(t.name, t);
    }

    return Array.from(byName.values());
  })();

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const estimatedMinutes =
      (Number(hours) || 0) * 60 +
      (Number(minutes) || 0);

    if (!name.trim()) {
      setError('Task name is required.');
      return;
    }

    if (estimatedMinutes <= 0) {
      setError('Estimated duration must be greater than 0.');
      return;
    }

    let finalFolderId = folderId || null;

    if (newFolder.trim()) {
      const folder = await addFolder(newFolder.trim());
      finalFolderId = folder.id;
    }

    /*
     * When editing, keep the same id (and therefore completion
     * history) for any mini-task whose name is unchanged. Only
     * genuinely new lines get a new id.
     */
    const existingByName = new Map(
      (task?.miniTasks || []).map((mt) => [mt.name, mt])
    );

    const miniTasks = miniTasksText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((miniTaskName) => {
        const existing = existingByName.get(miniTaskName);

        if (existing) {
          existingByName.delete(miniTaskName);
          return existing;
        }

        return {
          id: crypto.randomUUID(),
          name: miniTaskName,
          estimatedMinutes: 0,
        };
      });

    if (isEditing) {
      await updateTask(task.id, {
        name: name.trim(),
        estimatedMinutes,
        deadline: deadline || null,
        folderId: finalFolderId,
        dependsOn: dependsOn || null,
        miniTasks,
        weekId:
          addToWeek && activeWeek
            ? activeWeek.id
            : null,
      });
    } else {
      await addTask({
        name: name.trim(),
        estimatedMinutes,
        deadline: deadline || null,
        folderId: finalFolderId,
        dependsOn: dependsOn || null,
        miniTasks,
        weekId: addToWeek && activeWeek ? activeWeek.id : null,
      });
    }

    onClose();
  }

  return (
    <div className="card section-gap">
      <div className="row-between">
        <h2>{isEditing ? 'Edit task' : 'New task'}</h2>

        <button
          className="btn btn-ghost"
          onClick={onClose}
          type="button"
        >
          Cancel
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor={`${formId}-name`}>Task name</label>
          <input
            id={`${formId}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Complete CS50P problem set"
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${formId}-hours`}>Hours</label>
            <input
              id={`${formId}-hours`}
              type="number"
              min="0"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              onWheel={(e) => e.target.blur()}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-minutes`}>Minutes</label>
            <input
              id={`${formId}-minutes`}
              type="number"
              min="0"
              max="59"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              onWheel={(e) => e.target.blur()}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-deadline`}>Deadline (optional)</label>
          <input
            id={`${formId}-deadline`}
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor={`${formId}-folder`}>Folder</label>

            <select
              id={`${formId}-folder`}
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
            >
              <option value="">No folder</option>

              {folders.map((folder) => (
                <option
                  key={folder.id}
                  value={folder.id}
                >
                  {folder.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`${formId}-new-folder`}>New folder (optional)</label>

            <input
              id={`${formId}-new-folder`}
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              placeholder="Create a new folder"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-depends-on`}>Depends on (optional)</label>

          <select
            id={`${formId}-depends-on`}
            value={dependsOn}
            onChange={(e) => setDependsOn(e.target.value)}
          >
            <option value="">No dependency</option>

            {dependencyOptions.map((t) => (
              <option
                key={t.id}
                value={t.id}
              >
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-mini-tasks`}>Mini-tasks (optional)</label>

          <textarea
            id={`${formId}-mini-tasks`}
            value={miniTasksText}
            onChange={(e) => setMiniTasksText(e.target.value)}
            placeholder={
              'One mini-task per line\nRead chapter\nTake notes\nSolve exercises'
            }
            rows={5}
          />

          <small>
            Each line becomes an actionable mini-task.
            {isEditing &&
              ' Renaming or removing a line resets that mini-task\u2019s completion status.'}
          </small>
        </div>

        {activeWeek && (
          <label className="check section-gap">
            <input
              type="checkbox"
              checked={addToWeek}
              onChange={(e) => setAddToWeek(e.target.checked)}
            />

            <span>
              Add this task to the current week
            </span>
          </label>
        )}

        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}

        <button
          className="btn btn-primary"
          type="submit"
        >
          {isEditing ? 'Save changes' : 'Create task'}
        </button>
      </form>
    </div>
  );
}

function TaskRow({ task }) {
  const {
    activeWeek,
    weeks,
    addTask,
    updateTask,
    deleteTask,
    toggleTaskDone,
    reopenTask,
  } = useApp();

  const [editing, setEditing] = useState(false);

  const hasMiniTasks =
    Array.isArray(task.miniTasks) &&
    task.miniTasks.length > 0;

  async function handleAddToWeek() {
    if (!activeWeek) return;

    await updateTask(task.id, {
      weekId: activeWeek.id,
      status: 'active',
    });
  }

  /*
   * If this task is scheduled into a specific day of its week,
   * route completion through toggleTaskDone() so the day's
   * dailyRecord (and therefore streaks / Today / Weekly Report)
   * stays in sync with the task's own status. Only tasks with
   * no scheduled day (not yet planned into a week) fall back to
   * flipping task.status directly, since there's no daily record
   * to reconcile.
   */
  function findScheduledDay() {
    const week = weeks.find((w) => w.id === task.weekId);
    if (!week?.schedule) return null;

    const day = Object.keys(week.schedule.days).find((d) =>
      (week.schedule.days[d] || []).some(
        (entry) => entry.taskId === task.id
      )
    );

    return day ? { week, day } : null;
  }

  async function handleMarkDone() {
    /*
     * Tasks with mini-tasks are completed through their
     * mini-tasks on the Today page.
     */
    if (hasMiniTasks) return;

    const scheduled = findScheduledDay();

    if (scheduled) {
      await toggleTaskDone(scheduled.week.id, scheduled.day, task.id);
    } else {
      await updateTask(task.id, { status: 'done' });
    }
  }

  async function handleReopen() {
    await reopenTask(task.id);
  }

  async function handleDelete() {
    const confirmed = window.confirm(
      `Delete "${task.name}"?`
    );

    if (!confirmed) return;

    await deleteTask(task.id);
  }

  return (
    <div
      className={`card task-card${task.status === 'done' ? ' is-done' : ''}`}
    >
      <div className="row-between task-head">
        <div>
          <h3>{task.name}</h3>

          <div className="row row-wrap task-meta">
            <span className="badge">
              {formatMinutes(task.estimatedMinutes)}
            </span>

            {task.deadline && (
              <span className="badge">
                Due {task.deadline}
              </span>
            )}

            {hasMiniTasks && (
              <span className="badge">
                {task.miniTasks.length} mini-tasks
              </span>
            )}

            {task.dependsOn && (
              <span className="badge">
                Has dependency
              </span>
            )}

            {task.carriedFrom && (
              <span className="badge">
                Carried forward
              </span>
            )}
          </div>
        </div>

        <span
          className={`badge ${
            task.status === 'done'
              ? 'badge-teal'
              : 'badge-gold'
          }`}
        >
          {task.status === 'done'
            ? 'Done'
            : 'Active'}
        </span>
      </div>

      {hasMiniTasks && (
        <p className="task-note">
          Completion is tracked through the mini-tasks
          on the Today page.
        </p>
      )}

      <div className="row row-wrap task-actions">
        {task.status === 'done' ? (
          <button
            className="btn btn-ghost"
            onClick={handleReopen}
          >
            Reopen
          </button>
        ) : (
          !hasMiniTasks && (
            <button
              className="btn btn-primary"
              onClick={handleMarkDone}
            >
              Mark complete
            </button>
          )
        )}

        {activeWeek && task.weekId !== activeWeek.id && (
          <button
            className="btn btn-ghost"
            onClick={handleAddToWeek}
          >
            Add to this week
          </button>
        )}
                <button
          className="btn btn-ghost"
          onClick={() => setEditing(!editing)}
        >
          {editing ? 'Cancel' : 'Edit'}
        </button>

        <button
          className="btn btn-danger"
          onClick={handleDelete}
        >
          Delete
        </button>
      </div>

      {editing && (
        <div className="task-edit">
          <TaskForm
            task={task}
            onClose={() => setEditing(false)}
          />
        </div>
      )}
    </div>
  );
}
          

export default function Tasks() {
  const { tasks, folders } = useApp();
  const [showForm, setShowForm] = useState(false);

  const folderMap = Object.fromEntries(
    folders.map((folder) => [
      folder.id,
      folder,
    ])
  );

  const grouped = {};

  for (const task of tasks) {
    const key = task.folderId || 'unfiled';

    if (!grouped[key]) {
      grouped[key] = [];
    }

    grouped[key].push(task);
  }

  return (
    <div className="tasks-page">
      <PageHeader
        title="Tasks"
        description="Manage the work that can be scheduled into your weeks."
      >
        <button
          className="btn btn-primary"
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? 'Close' : '+ New task'}
        </button>
      </PageHeader>

      {showForm && (
        <TaskForm
          onClose={() => setShowForm(false)}
        />
      )}

      {tasks.length === 0 ? (
        <EmptyState>
          <p>
            No tasks yet. Create your first task to begin.
          </p>
        </EmptyState>
      ) : (
        Object.entries(grouped).map(
          ([folderId, folderTasks]) => (
            <section
              key={folderId}
              className="folder-section"
            >
              <h2 className="folder-title">
                {folderId === 'unfiled'
                  ? 'Unfiled'
                  : folderMap[folderId]?.name ||
                    'Unknown folder'}
              </h2>

              {folderTasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                />
              ))}
            </section>
          )
        )
      )}
    </div>
  );
}