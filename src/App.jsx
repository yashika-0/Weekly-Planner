import React, { useEffect, useRef, useState } from 'react';
import { HashRouter, Routes, Route, useLocation } from 'react-router-dom';
import Nav from './components/Nav';
import Icon from './components/Icon';
import ThemeToggle from './components/ThemeToggle';
import { ThemeProvider } from './theme/ThemeProvider';
import { AppProvider, useApp } from './context/AppContext';
import Dashboard from './pages/Dashboard';
import Tasks from './pages/Tasks';
import WeeklyPlanner from './pages/WeeklyPlanner';
import Today from './pages/Today';
import WeeklyReport from './pages/WeeklyReport';
import History from './pages/History';
import Settings from './pages/Settings';
import Help from './pages/Help';
import { AuthProvider } from './auth/AuthContext';
import AuthGate from './auth/AuthGate';

function Shell() {
  const { loaded, loadError } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const menuBtnRef = useRef(null);
  const mainRef = useRef(null);
  const wasOpen = useRef(false);

  // Close the mobile drawer on navigation.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Close it when the viewport becomes wide enough for the permanent sidebar.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 820px)');
    const onChange = (e) => {
      if (e.matches) setDrawerOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Return focus to the menu button whenever the drawer closes.
  useEffect(() => {
    if (wasOpen.current && !drawerOpen) menuBtnRef.current?.focus();
    wasOpen.current = drawerOpen;
  }, [drawerOpen]);

  if (!loaded && loadError) {
    return (
      <div className="loading" role="alert">
        <div className="loading-card">
          <span>{loadError}</span>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div className="loading" role="status">
        <div className="loading-card">
          <span className="spinner" aria-hidden="true" />
          <span>Loading your data…</span>
        </div>
      </div>
    );
  }
  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="topbar" inert={drawerOpen || undefined}>
        <button
          type="button"
          ref={menuBtnRef}
          className="icon-btn"
          aria-label="Open navigation"
          aria-expanded={drawerOpen}
          aria-controls="app-sidebar"
          onClick={() => setDrawerOpen(true)}
        >
          <Icon name="menu" />
        </button>
        <div className="brand">
          <span className="brand-mark"><Icon name="check" /></span>
          <span>Study<span>Planner</span></span>
        </div>
        <ThemeToggle />
      </header>
      <Nav open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      {drawerOpen && (
        <button
          type="button"
          className="drawer-scrim"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <main
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
        className="main"
        inert={drawerOpen || undefined}
      >
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/planner" element={<WeeklyPlanner />} />
          <Route path="/today" element={<Today />} />
          <Route path="/report" element={<WeeklyReport />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/help" element={<Help />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AuthGate>
          <AppProvider>
            <HashRouter>
              <Shell />
            </HashRouter>
          </AppProvider>
        </AuthGate>
      </AuthProvider>
    </ThemeProvider>
  );
}