import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Help & Guide page', () => {
  test('is reachable from the sidebar and lists every section', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/');
    await page.getByRole('link', { name: 'Help & Guide' }).click();
    await expect(page).toHaveURL(/#\/help$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Help & Guide' })).toBeVisible();
    for (const name of ['Getting started', 'Dashboard', 'Weekly Planner', "Today's workload", 'History & reports', 'Settings']) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: 'Help & Guide' })).toHaveAttribute('aria-current', 'page');
  });

  test('contents buttons jump to a section', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await page.goto('/#/help');
    await page.getByRole('navigation', { name: 'On this page' }).getByRole('button', { name: 'Settings' }).click();
    await expect(page.locator('#settings')).toBeInViewport();
  });

  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 820, 390]) {
      test(`no overflow and no axe violations: ${theme} @ ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/#/settings');
        await page.getByRole('radio', { name: theme === 'dark' ? 'Dark' : 'Light' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/#/help');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByRole('heading', { level: 1, name: 'Help & Guide' })).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
      });
    }
  }

  test('existing pages and their navigation still work', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/help');
    for (const [name, url] of [['Tasks', /#\/tasks$/], ['Settings', /#\/settings$/], ['Dashboard', /#\/$/]]) {
      await page.getByRole('link', { name, exact: true }).first().click();
      await expect(page).toHaveURL(url);
    }
  });
});
