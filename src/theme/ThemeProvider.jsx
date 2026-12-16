import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as db from '../db';

/*
 * Theme preference: "light" | "dark" | "system", stored in the existing
 * IndexedDB `meta` store under the key "theme" via db.getMeta / db.setMeta.
 *
 * The page is hidden by index.html (html[data-theme-pending]) until the
 * theme is known or the read timeout expires. A timeout reveals the page
 * with the default light theme while allowing a late-arriving saved theme
 * to still apply, unless the user has already chosen a theme manually.
 */

const KEY = 'theme';
const VALID = ['light', 'dark', 'system'];
const READ_TIMEOUT_MS = 1200;

const ThemeContext = createContext(null);

const systemQuery = () =>
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

function resolve(pref) {
  if (pref === 'dark') return 'dark';
  if (pref === 'system') return systemQuery()?.matches ? 'dark' : 'light';
  return 'light';
}

function apply(pref) {
  const resolved = resolve(pref);
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.removeAttribute('data-theme-pending');
  return resolved;
}

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState('light');
  const [resolved, setResolved] = useState('light');
  const touched = useRef(false);

  // Initial load.
  useEffect(() => {
    let cancelled = false;
    let settled = false;

    const timer = setTimeout(() => {
      if (cancelled || settled) return;
      if (touched.current) {
        document.documentElement.removeAttribute('data-theme-pending');
        return;
      }
      setPreference('light');
      setResolved(apply('light'));
    }, READ_TIMEOUT_MS);

    Promise.resolve()
      .then(() => db.getMeta(KEY, null))
      .then((saved) => (VALID.includes(saved) ? saved : 'light'))
      .catch(() => 'light')
      .then((pref) => {
        settled = true;
        clearTimeout(timer);
        if (cancelled || touched.current) {
          // The user already chose something; only make sure the page is visible.
          document.documentElement.removeAttribute('data-theme-pending');
          return;
        }
        setPreference(pref);
        setResolved(apply(pref));
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Follow the operating system while "System" is selected.
  useEffect(() => {
    if (preference !== 'system') return undefined;
    const mq = systemQuery();
    if (!mq) return undefined;
    const onChange = () => setResolved(apply('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [preference]);

  const setTheme = useCallback((next) => {
    if (!VALID.includes(next)) return;
    touched.current = true;
    setPreference(next);
    setResolved(apply(next));
    // A failed write must not break the UI; the choice still applies this session.
    Promise.resolve()
      .then(() => db.setMeta(KEY, next))
      .catch(() => {});
  }, []);

  const value = useMemo(
    () => ({ preference, resolved, setTheme }),
    [preference, resolved, setTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
