import React, { useEffect, useState } from 'react';
import * as db from '../db';
import { useApp } from '../context/AppContext';
import { useAuth } from '../auth/AuthContext';
import { importLocal } from '../api/remote';
import { isoDate } from '../utils/dates';

const STORES = ['weeks', 'tasks', 'folders', 'dailyRecords', 'weeklyReports'];

async function readLocal() {
  const out = {};
  for (const s of STORES) out[s] = await db.getAll(s);
  return out;
}

// Shown only in API mode: account, backup of the browser's own data, and
// the one-time import. IndexedDB is only ever READ here, never changed.
export default function RemoteSettings() {
  const { user, logout } = useAuth();
  const { refreshAll } = useApp();
  const [local, setLocal] = useState(null); // null = loading, object = counts
  const [backedUp, setBackedUp] = useState(false);
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    readLocal()
      .then((d) => setLocal({ tasks: d.tasks.length, weeks: d.weeks.length }))
      .catch(() => setLocal({ tasks: 0, weeks: 0, unreadable: true }));
  }, []);

  const hasLocal = local && (local.tasks > 0 || local.weeks > 0);

  async function download() {
    const data = await readLocal();
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), data }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weekly-planner-backup-${isoDate(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackedUp(true);
  }

  async function run(dryRun) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await readLocal();
      const res = await importLocal(data, dryRun);
      if (res.alreadyImported) {
        setMessage('This data was already imported into your account.');
        setPreview(null);
      } else if (dryRun) {
        setPreview(res.summary);
      } else {
        setPreview(null);
        setMessage('Import complete. Your local data was not changed.');
        await refreshAll();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Account</h2>
        <p>Signed in as <strong>{user?.email}</strong>. Your planner is stored in your account.</p>
        <button className="btn btn-secondary" onClick={logout}>Sign out</button>
      </div>

      <div className="card">
        <h2>Local data</h2>
        {local === null && <p>Checking this browser…</p>}
        {local && !hasLocal && <p>No local planner data was found in this browser.</p>}
        {hasLocal && (
          <>
            <p>
              This browser still holds planner data from the offline version
              ({local.tasks} tasks, {local.weeks} weeks). You can copy it into your account.
              The local copy is never changed or deleted.
            </p>
            <ol className="help-steps">
              <li>
                <button className="btn btn-secondary" onClick={download}>Download backup (JSON)</button>
                {backedUp && <span className="muted"> Backup downloaded.</span>}
              </li>
              <li>
                <button className="btn btn-secondary" disabled={!backedUp || busy} onClick={() => run(true)}>
                  Check import
                </button>
              </li>
              <li>
                <button className="btn btn-primary" disabled={!preview || busy} onClick={() => run(false)}>
                  Import into my account
                </button>
              </li>
            </ol>
            {preview && (
              <div className="notice" role="status">
                <h3>Ready to import</h3>
                <p>
                  {preview.counts.tasks} tasks, {preview.counts.weeks} weeks,{' '}
                  {preview.counts.reports} reports, {preview.counts.completions} completed items.
                </p>
                {preview.warnings.length > 0 && (
                  <ul className="help-list">
                    {preview.warnings.map((w) => <li key={w}>{w}</li>)}
                  </ul>
                )}
              </div>
            )}
            {message && <p role="status">{message}</p>}
            {error && <p className="error-text" role="alert">{error}</p>}
          </>
        )}
      </div>
    </>
  );
}
