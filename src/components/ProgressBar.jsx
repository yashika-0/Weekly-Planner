import React from 'react';

// Presentational only: colour thresholds mirror the ones the Dashboard
// already used (>= 90 good, >= 80 fair, otherwise low; null = no data).
export default function ProgressBar({ pct, label }) {
  const hasValue = pct !== null && pct !== undefined;
  const tone = !hasValue ? 'none' : pct >= 90 ? 'good' : pct >= 80 ? 'fair' : 'low';

  return (
    <div
      className="progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={hasValue ? pct : undefined}
      aria-valuetext={hasValue ? `${pct}%` : 'No data'}
    >
      <div className={`progress-fill ${tone}`} style={{ width: `${hasValue ? pct : 0}%` }} />
    </div>
  );
}
