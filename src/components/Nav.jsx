import React, { useEffect, useRef } from 'react';
import { isRemote } from '../api/client';
import { NavLink } from 'react-router-dom';
import Icon from './Icon';
import ThemeToggle from './ThemeToggle';

const LINKS = [
  { to: '/', label: 'Dashboard', end: true, icon: 'dashboard' },
  { to: '/tasks', label: 'Tasks', icon: 'tasks' },
  { to: '/planner', label: 'Weekly Planner', icon: 'planner' },
  { to: '/today', label: 'Today', icon: 'today' },
  { to: '/report', label: 'Weekly Report', icon: 'report' },
  { to: '/history', label: 'History', icon: 'history' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
  { to: '/help', label: 'Help & Guide', icon: 'help' },
];

const FOCUSABLE = 'a[href], button:not([disabled])';

// `open` / `onClose` drive the mobile slide-over drawer; on wider screens the
// same element is the permanent sidebar (or icon rail) and they are ignored.
export default function Nav({ open = false, onClose = () => {} }) {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) ref.current?.querySelector('a[href]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const handleDocumentKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => document.removeEventListener('keydown', handleDocumentKeyDown);
  }, [open]);

  const onKeyDown = (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(ref.current.querySelectorAll(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const dialogProps = open
    ? { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Main navigation' }
    : {};

  return (
    <aside
      id="app-sidebar"
      ref={ref}
      className={'sidebar' + (open ? ' open' : '')}
      onKeyDown={onKeyDown}
      {...dialogProps}
    >
      <div className="brand">
        <span className="brand-mark"><Icon name="check" /></span>
        <span className="brand-text">Study<span>Planner</span></span>
      </div>
      <nav aria-label="Primary">
        {LINKS.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            title={l.label}
            aria-label={l.label}
            className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}
          >
            <Icon name={l.icon} />
            <span className="nav-label">{l.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-footer">
        <ThemeToggle withLabel />
        <div className="footnote">{isRemote ? 'Signed in. Your planner is saved to your account.' : 'Local-only. Nothing leaves this browser.'}</div>
      </div>
    </aside>
  );
}