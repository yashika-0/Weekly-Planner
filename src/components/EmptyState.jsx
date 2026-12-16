import React from 'react';

export default function EmptyState({ className = '', children }) {
  return <div className={`empty-state ${className}`.trim()}>{children}</div>;
}
