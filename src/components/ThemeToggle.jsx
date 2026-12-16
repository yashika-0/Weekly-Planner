import React from 'react';
import Icon from './Icon';
import { useTheme } from '../theme/ThemeProvider';

export default function ThemeToggle({ withLabel = false }) {
  const { resolved, setTheme } = useTheme();
  const next = resolved === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} theme`;

  return (
    <button
      type="button"
      className={withLabel ? 'btn btn-ghost theme-toggle' : 'icon-btn'}
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
    >
      <Icon name={resolved === 'dark' ? 'sun' : 'moon'} />
      {withLabel && (
        <span className="nav-label">{resolved === 'dark' ? 'Light theme' : 'Dark theme'}</span>
      )}
    </button>
  );
}
