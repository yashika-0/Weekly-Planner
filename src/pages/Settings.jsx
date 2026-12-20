import React, { useRef } from 'react';
import { useApp } from '../context/AppContext';
import { useTheme } from '../theme/ThemeProvider';
import PageHeader from '../components/PageHeader';
import Icon from '../components/Icon';

const OPTIONS = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'system', label: 'System', icon: 'monitor' },
];

function ThemeChoice() {
  const { preference, setTheme } = useTheme();
  const refs = useRef([]);

  const onKeyDown = (e, index) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const next = (index + keys[e.key] + OPTIONS.length) % OPTIONS.length;
    setTheme(OPTIONS[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div className="segmented" role="radiogroup" aria-label="Theme">
      {OPTIONS.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={preference === o.value}
          tabIndex={preference === o.value ? 0 : -1}
          ref={(el) => (refs.current[i] = el)}
          onClick={() => setTheme(o.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <Icon name={o.icon} />
          {o.label}
        </button>
      ))}
    </div>
  );
}

import { isRemote } from '../api/client';
import RemoteSettings from '../components/RemoteSettings';

export default function Settings() {
  const { refreshAll } = useApp();

  const handleRefresh = async () => {
    await refreshAll();
  };

  return (
    <section className="settings-page">
      <PageHeader title="Settings" description="Local application settings." />

      <div className="card-stack settings-stack">
        <div className="card">
          <h2>Appearance</h2>
          <p>
            Choose a theme. System follows your device setting.
          </p>
          <ThemeChoice />
        </div>

        {isRemote && <RemoteSettings />}

        {!isRemote && (
        <div className="card">
          <h2>Storage</h2>

          <p>
            This version of StudyPlanner stores its data locally in
            your browser using IndexedDB.
          </p>

          <button
            className="btn btn-secondary"
            onClick={handleRefresh}
          >
            Refresh Local Data
          </button>
        </div>

        )}

        {!isRemote && (
        <div className="card">
          <h2>V1 scope</h2>

          <p>
            No account, cloud synchronization, hosting, or external
            database is used.
          </p>
        </div>
        )}
      </div>
    </section>
  );
}
