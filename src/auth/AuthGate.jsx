import React from 'react';
import { useAuth } from './AuthContext';
import Login from '../pages/Login';

// Renders the app only for a signed-in user. `key` resets all app state when
// the account changes so data can never leak between users.
export default function AuthGate({ children }) {
  const { status, user } = useAuth();

  if (status === 'loading') {
    return <p className="auth-status" role="status">Loading…</p>;
  }
  if (status === 'error') {
    return (
      <div className="auth-page">
        <div className="card">
          <h1>Can't reach the server</h1>
          <p>Check your connection and reload the page.</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
  if (status === 'anon') return <Login />;
  return <React.Fragment key={user?.id ?? 'local'}>{children}</React.Fragment>;
}
