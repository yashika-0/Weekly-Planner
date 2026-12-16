import React from 'react';

export default function StatTile({ value, label, className = '', size = '', children }) {
  return (
    <div className={`card stat ${className}`.trim()}>
      <span className={`value mono${size ? ` value-${size}` : ''}`}>{value}</span>
      <span className="label">{label}</span>
      {children}
    </div>
  );
}
