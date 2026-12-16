import { test, expect } from '@playwright/test';

async function seedThemeInIDB(page, theme) {
  await page.evaluate(async (value) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('study-planner', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('weeks')) db.createObjectStore('weeks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('tasks')) {
          const t = db.createObjectStore('tasks', { keyPath: 'id' });
          t.createIndex('weekId', 'weekId', { unique: false });
          t.createIndex('folderId', 'folderId', { unique: false });
        }
        if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('dailyRecords')) {
          const d = db.createObjectStore('dailyRecords', { keyPath: 'id' });
          d.createIndex('weekId', 'weekId', { unique: false });
        }
        if (!db.objectStoreNames.contains('weeklyReports')) db.createObjectStore('weeklyReports', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ key: 'theme', value });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, theme);
}

test.describe('Theme loading, persistence, and Graphite + Violet palette', () => {
  test('defaults to light theme (Sage preserved) and switches to Graphite + Violet dark theme with persistence', async ({ page }) => {
    await page.goto('/#/settings');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-pending', '');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const lightTokens = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return {
        bg: s.getPropertyValue('--bg').trim().toLowerCase(),
        accentStrong: s.getPropertyValue('--accent-strong').trim().toLowerCase(),
        accentSoft: s.getPropertyValue('--accent-soft').trim().toLowerCase(),
      };
    });
    expect(lightTokens).toEqual({
      bg: '#f7f7f3',
      accentStrong: '#52695a',
      accentSoft: '#e6eee8',
    });

    // Switch to Dark in Settings
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');

    const darkTokens = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return {
        bg: s.getPropertyValue('--bg').trim().toLowerCase(),
        surface: s.getPropertyValue('--surface').trim().toLowerCase(),
        surfaceMuted: s.getPropertyValue('--surface-muted').trim().toLowerCase(),
        border: s.getPropertyValue('--border').trim().toLowerCase(),
        text: s.getPropertyValue('--text').trim().toLowerCase(),
        textMuted: s.getPropertyValue('--text-muted').trim().toLowerCase(),
        accent: s.getPropertyValue('--accent').trim().toLowerCase(),
        accentStrong: s.getPropertyValue('--accent-strong').trim().toLowerCase(),
        accentSoft: s.getPropertyValue('--accent-soft').trim().toLowerCase(),
      };
    });

    expect(darkTokens).toEqual({
      bg: '#151519',
      surface: '#222229',
      surfaceMuted: '#2d2c36',
      border: '#3a3945',
      text: '#f0eef5',
      textMuted: '#b4b0c0',
      accent: '#8b5cf6',
      accentStrong: '#a78bfa',
      accentSoft: '#302743',
    });

    // Ensure old green-tinted dark values are gone
    expect(Object.values(darkTokens)).not.toContain('#171b19');
    expect(Object.values(darkTokens)).not.toContain('#222824');
    expect(Object.values(darkTokens)).not.toContain('#91ad96');
    expect(Object.values(darkTokens)).not.toContain('#2c3b31');

    // Reload and verify dark theme persists from IndexedDB
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');

    // Toggle back to Light using sidebar ThemeToggle
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('System theme follows OS preference and reacts to live OS color scheme changes', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/#/settings');

    await page.getByRole('radio', { name: 'System' }).click();
    await expect(page.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Live OS change while System is selected
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Reload while OS prefers dark
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await expect(page.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('becomes visible after 1.2s timeout on delayed IndexedDB read and still applies late saved theme', async ({ page }) => {
    // Seed "dark" first on the origin, then navigate via about:blank so addInitScript runs on a fresh document load
    await page.goto('/');
    await seedThemeInIDB(page, 'dark');

    await page.addInitScript(() => {
      window.__themeReadDelayed = false;
      window.__themeReadResolved = false;
      const origGet = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        const req = origGet.call(this, key);
        if (this.name === 'meta' && key === 'theme') {
          window.__themeReadDelayed = true;
          let storedHandler = null;
          Object.defineProperty(req, 'onsuccess', {
            configurable: true,
            get() {
              return storedHandler;
            },
            set(fn) {
              storedHandler = fn;
            },
          });
          req.addEventListener('success', (evt) => {
            setTimeout(() => {
              window.__themeReadResolved = true;
              if (typeof storedHandler === 'function') {
                storedHandler.call(req, evt);
              }
            }, 1900);
          });
        }
        return req;
      };
    });

    await page.goto('about:blank');
    const start = Date.now();
    await page.goto('/#/settings');

    // Shortly after the 1.2s timeout (before 1.9s DB response), app must be visible with light fallback
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute('data-theme-pending'),
      null,
      { timeout: 1700 }
    );
    const elapsedToVisible = Date.now() - start;
    expect(elapsedToVisible).toBeLessThan(1800);
    expect(await page.evaluate(() => window.__themeReadDelayed)).toBe(true);
    expect(await page.evaluate(() => window.__themeReadResolved)).toBe(false);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Once the delayed IndexedDB read resolves at ~1.9s, saved "dark" theme must apply
    await page.waitForFunction(
      () => document.documentElement.getAttribute('data-theme') === 'dark',
      null,
      { timeout: 3000 }
    );
    expect(await page.evaluate(() => window.__themeReadResolved)).toBe(true);
    await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  });

  test('manual theme change during pending delayed IndexedDB read is never overwritten by late response', async ({ page }) => {
    await page.goto('/');
    await seedThemeInIDB(page, 'dark');

    await page.addInitScript(() => {
      window.__themeReadDelayed = false;
      window.__themeReadResolved = false;
      const origGet = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        const req = origGet.call(this, key);
        if (this.name === 'meta' && key === 'theme') {
          window.__themeReadDelayed = true;
          let storedHandler = null;
          Object.defineProperty(req, 'onsuccess', {
            configurable: true,
            get() {
              return storedHandler;
            },
            set(fn) {
              storedHandler = fn;
            },
          });
          req.addEventListener('success', (evt) => {
            setTimeout(() => {
              window.__themeReadResolved = true;
              if (typeof storedHandler === 'function') {
                storedHandler.call(req, evt);
              }
            }, 2400);
          });
        }
        return req;
      };
    });

    await page.goto('about:blank');
    await page.goto('/#/settings');

    // Wait for 1.2s timeout to make UI visible (while DB read is still pending until 2.4s)
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute('data-theme-pending'),
      null,
      { timeout: 1700 }
    );
    expect(await page.evaluate(() => window.__themeReadDelayed)).toBe(true);
    expect(await page.evaluate(() => window.__themeReadResolved)).toBe(false);

    // User manually selects System (under OS light) while DB read for "dark" is still pending
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('radio', { name: 'System' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Wait until the late DB response ("dark") has definitely resolved
    await page.waitForFunction(() => window.__themeReadResolved === true, null, { timeout: 3500 });
    // Wait an extra microtask/frame to ensure any late handler had a chance to run
    await page.waitForTimeout(150);

    await expect(page.getByRole('radio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('failed IndexedDB theme read falls back safely and keeps app visible', async ({ page }) => {
    await page.addInitScript(() => {
      const origGet = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        const req = origGet.call(this, key);
        if (this.name === 'meta' && key === 'theme') {
          let onSuccess = null;
          let onError = null;
          Object.defineProperty(req, 'onsuccess', {
            configurable: true,
            get: () => onSuccess,
            set: (fn) => { onSuccess = fn; },
          });
          Object.defineProperty(req, 'onerror', {
            configurable: true,
            get: () => onError,
            set: (fn) => { onError = fn; },
          });
          Object.defineProperty(req, 'error', {
            configurable: true,
            get: () => new DOMException('Simulated theme read failure', 'UnknownError'),
          });
          req.addEventListener('success', () => {
            if (typeof onError === 'function') {
              onError.call(req, new Event('error'));
            }
          });
        }
        return req;
      };
    });

    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/#/settings');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-pending', '');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(pageErrors).toEqual([]);
  });
});
