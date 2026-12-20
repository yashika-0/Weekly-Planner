import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isRemote, request, setToken, getToken } from '../api/client';

const AuthContext = createContext(null);

// Local mode (no VITE_API_URL): there is no login, status is always 'authed'.
export function AuthProvider({ children }) {
  const [state, setState] = useState(
    isRemote ? { status: 'loading', user: null } : { status: 'authed', user: null }
  );

  useEffect(() => {
    if (!isRemote) return undefined;
    let cancelled = false;
    (async () => {
      if (!getToken()) {
        setState({ status: 'anon', user: null });
        return;
      }
      try {
        const data = await request('GET', '/auth/me');
        if (!cancelled) setState({ status: 'authed', user: data.user });
      } catch (err) {
        // A network failure must not log the user out; an invalid token does.
        if (!cancelled) setState({ status: err.status === 401 ? 'anon' : 'error', user: null });
      }
    })();
    const onUnauthorized = () => setState({ status: 'anon', user: null });
    window.addEventListener('wp:unauthorized', onUnauthorized);
    return () => {
      cancelled = true;
      window.removeEventListener('wp:unauthorized', onUnauthorized);
    };
  }, []);

  const finish = useCallback((data) => {
    setToken(data.token);
    setState({ status: 'authed', user: data.user });
  }, []);

  const login = useCallback(
    async (email, password) =>
      finish(await request('POST', '/auth/login', { email, password }, { auth: false })),
    [finish]
  );
  const register = useCallback(
    async (email, password, displayName) =>
      finish(
        await request('POST', '/auth/register', { email, password, ...(displayName ? { displayName } : {}) }, { auth: false })
      ),
    [finish]
  );
  const logout = useCallback(() => {
    setToken(null);
    setState({ status: 'anon', user: null });
  }, []);

  const value = useMemo(
    () => ({ ...state, remote: isRemote, login, register, logout }),
    [state, login, register, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
