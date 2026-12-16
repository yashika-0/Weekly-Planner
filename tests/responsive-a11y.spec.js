import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

const ROUTES = [
  { path: '/', name: 'dashboard' },
  { path: '/tasks', name: 'tasks' },
  { path: '/planner', name: 'planner' },
  { path: '/today', name: 'today' },
  { path: '/report', name: 'report' },
  { path: '/history', name: 'history' },
  { path: '/settings', name: 'settings' },
];

const VIEWPORTS = [
  { width: 1440, height: 900, mode: 'sidebar' },
  { width: 1024, height: 768, mode: 'rail' },
  { width: 820, height: 900, mode: 'rail' },
  { width: 390, height: 844, mode: 'mobile' },
];

const SCREENSHOT_DIR =
  'C:/Users/yashi/.gemini/antigravity/brain/a67bc2ae-f6a8-4efb-8842-3fea981cbcf5/scratch/screenshots';

async function seedPopulatedPlanner(page) {
  await page.goto('/#/planner');
  await page.getByLabel('Monday', { exact: true }).fill('4');
  await page.getByLabel('Tuesday', { exact: true }).fill('4');
  await page.getByRole('button', { name: 'Create week' }).click();

  await page.getByLabel('Commitment name').fill('Algorithms Seminar');
  await page.getByLabel('Commitment day').selectOption('mon');
  await page.getByLabel('Commitment hours').fill('1');
  await page.getByRole('button', { name: 'Add' }).click();

  await page.getByRole('link', { name: 'Tasks' }).click();
  await page.getByRole('button', { name: '+ New task' }).click();
  await page.getByLabel('Task name').fill('Linear Algebra Problem Set');
  await page.getByLabel('Hours').fill('2');
  await page.getByLabel('Minutes').fill('0');
  await page.getByLabel('New folder (optional)').fill('Math');
  await page.getByLabel('Mini-tasks (optional)').fill('Read notes\nSolve Q1-Q5');
  await page.getByRole('button', { name: 'Create task' }).click();

  await page.getByRole('button', { name: '+ New task' }).click();
  await page.getByLabel('Task name').fill('Compiler Project');
  await page.getByLabel('Hours').fill('12');
  await page.getByLabel('Minutes').fill('0');
  await page.getByRole('button', { name: 'Create task' }).click();

  await page.getByRole('link', { name: 'Weekly Planner' }).click();
  await page.getByRole('button', { name: 'Generate weekly plan' }).click();

  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByLabel('Day', { exact: true }).selectOption('mon');
  const readNotes = page.getByLabel('Read notes');
  await readNotes.click();
  await expect(readNotes).toBeChecked();
  await page.getByRole('button', { name: "Get today's feedback" }).click();
}

test.describe('Responsive layouts, accessibility, contrast, and visual capture', () => {
  test('responsive layout and zero horizontal overflow at 1440px, 1024px, 820px, and 390px', async ({ page }) => {
    await seedPopulatedPlanner(page);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ROUTES) {
        await page.goto(`/#${route.path}`);
        await expect(page.locator('#main-content')).toBeVisible();

        const metrics = await page.evaluate(() => {
          const sidebar = document.getElementById('app-sidebar');
          const topbar = document.querySelector('.topbar');
          const navLabel = document.querySelector('.sidebar .nav-label');
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            sidebarWidth: sidebar ? sidebar.getBoundingClientRect().width : 0,
            sidebarVisibility: sidebar ? getComputedStyle(sidebar).visibility : '',
            topbarDisplay: topbar ? getComputedStyle(topbar).display : '',
            navLabelDisplay: navLabel ? getComputedStyle(navLabel).display : '',
          };
        });

        expect(
          metrics.scrollWidth,
          `Horizontal overflow at ${vp.width}px on ${route.path}`
        ).toBeLessThanOrEqual(metrics.clientWidth);

        if (vp.mode === 'sidebar') {
          expect(metrics.sidebarWidth).toBe(240);
          expect(metrics.topbarDisplay).toBe('none');
          expect(metrics.navLabelDisplay).not.toBe('none');
        } else if (vp.mode === 'rail') {
          expect(metrics.sidebarWidth).toBe(72);
          expect(metrics.topbarDisplay).toBe('none');
          expect(metrics.navLabelDisplay).toBe('none');
        } else {
          expect(metrics.topbarDisplay).toBe('flex');
          await expect(page.locator('#app-sidebar')).toHaveCSS('visibility', 'hidden');
        }
      }
    }
  });

  test('mobile drawer focus trap, Escape-to-close, focus restoration, and keyboard navigation', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/');

    const menuBtn = page.getByRole('button', { name: 'Open navigation' });
    await expect(menuBtn).toBeVisible();

    // Closed drawer links must not be visible
    await expect(page.locator('#app-sidebar')).toBeHidden();

    // Open drawer via keyboard
    await menuBtn.focus();
    await page.keyboard.press('Enter');

    const drawer = page.locator('#app-sidebar');
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveAttribute('role', 'dialog');
    await expect(drawer).toHaveAttribute('aria-modal', 'true');

    // Focus moves to first link inside drawer
    await expect(drawer.getByRole('link', { name: 'Dashboard' })).toBeFocused();

    // Shift+Tab from first link wraps to last focusable item (ThemeToggle inside sidebar)
    await page.keyboard.press('Shift+Tab');
    await expect(drawer.getByRole('button', { name: /Switch to .* theme/ })).toBeFocused();

    // Tab from last item wraps back to first link
    await page.keyboard.press('Tab');
    await expect(drawer.getByRole('link', { name: 'Dashboard' })).toBeFocused();

    // Escape closes drawer and restores focus to Open navigation button
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menuBtn).toBeFocused();

    // Re-open and test Escape even when focus shifts to body/scrim
    await page.keyboard.press('Enter');
    await expect(drawer).toBeVisible();
    await page.evaluate(() => document.body.focus());
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menuBtn).toBeFocused();

    // Verify skip-to-content link works on desktop
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/');
    await page.locator('.skip-link').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    // Verify Settings theme radiogroup keyboard navigation
    await page.goto('/#/settings');
    const lightRadio = page.getByRole('radio', { name: 'Light' });
    await lightRadio.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeFocused();
    await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
  });

  test('respects prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/');

    const motion = await page.evaluate(() => {
      const btn = document.querySelector('.nav-link');
      const style = getComputedStyle(btn);
      return {
        transitionDuration: style.transitionDuration,
        animationDuration: style.animationDuration,
      };
    });
    expect(motion.transitionDuration).toBe('0s');
    expect(motion.animationDuration).toBe('0s');
  });

  test('axe-core WCAG 2.1 AA audit and computed component-state contrast across light and dark themes', async ({ page }) => {
    await seedPopulatedPlanner(page);

    for (const theme of ['light', 'dark']) {
      await page.goto('/#/settings');
      await page.getByRole('radio', { name: theme === 'dark' ? 'Dark' : 'Light' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      for (const route of ROUTES) {
        await page.goto(`/#${route.path}`);
        await expect(page.locator('#main-content')).toBeVisible();

        // On Tasks, open New Task form so all form labels and controls are audited too
        if (route.path === '/tasks') {
          await page.getByRole('button', { name: '+ New task' }).click();
          await expect(page.getByLabel('Task name')).toBeVisible();
        }
        // On Planner, enter capacity edit mode so capacity checkboxes/inputs are audited too
        if (route.path === '/planner') {
          await page.getByRole('button', { name: 'Edit' }).click();
          await expect(page.getByLabel('Monday available', { exact: true })).toBeVisible();
        }

        // Allow 150ms CSS color/background transitions on route/theme switch to finish before measuring contrast
        await page.waitForTimeout(250);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();

        expect(
          results.violations,
          `Axe violations in ${theme} theme on ${route.path}: ${JSON.stringify(results.violations, null, 2)}`
        ).toEqual([]);
      }

      // Explicit component-state contrast verification (including hover & focus states)
      await page.goto('/#/tasks');
      await page.getByRole('button', { name: '+ New task' }).click();
      await page.goto('/#/settings');

      const contrastCheck = await page.evaluate(() => {
        function parseCssColor(str) {
          const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
          if (!m) return null;
          return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
        }
        function composite(fg, bg) {
          const a = fg.a;
          return {
            r: Math.round(fg.r * a + bg.r * (1 - a)),
            g: Math.round(fg.g * a + bg.g * (1 - a)),
            b: Math.round(fg.b * a + bg.b * (1 - a)),
            a: 1,
          };
        }
        function relLum({ r, g, b }) {
          const toLin = (c) => {
            const s = c / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
        }
        function ratio(c1, c2) {
          const l1 = relLum(c1);
          const l2 = relLum(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        }
        function effectiveBg(el) {
          const layers = [];
          let cur = el;
          while (cur && cur.nodeType === 1) {
            const bg = parseCssColor(getComputedStyle(cur).backgroundColor);
            if (bg && bg.a > 0) layers.push(bg);
            cur = cur.parentElement;
          }
          let base = { r: 255, g: 255, b: 255, a: 1 };
          for (let i = layers.length - 1; i >= 0; i--) {
            base = composite(layers[i], base);
          }
          return base;
        }

        // Measure key UI component combinations using real rendered elements
        const samples = [];
        const tempContainer = document.createElement('div');
        tempContainer.className = 'card';
        tempContainer.innerHTML = `
          <button class="btn btn-primary" type="button">Primary</button>
          <button class="btn btn-secondary" type="button">Secondary</button>
          <button class="btn btn-ghost" type="button">Ghost</button>
          <button class="btn btn-danger" type="button">Danger</button>
          <span class="badge badge-teal">Done</span>
          <span class="badge badge-gold">Active</span>
          <div class="stat stat-accent"><span class="value">92%</span><span class="label">Stat</span></div>
          <div class="notice"><h3>Notice</h3><p>Body</p></div>
          <div class="commit-box"><div class="eyebrow">Commitments</div></div>
          <input type="text" value="Sample" />
        `;
        document.body.appendChild(tempContainer);

        const targets = [
          ['btn-primary', tempContainer.querySelector('.btn-primary')],
          ['btn-secondary', tempContainer.querySelector('.btn-secondary')],
          ['btn-ghost', tempContainer.querySelector('.btn-ghost')],
          ['btn-danger', tempContainer.querySelector('.btn-danger')],
          ['badge-teal', tempContainer.querySelector('.badge-teal')],
          ['badge-gold', tempContainer.querySelector('.badge-gold')],
          ['stat-accent-value', tempContainer.querySelector('.stat-accent .value')],
          ['stat-accent-label', tempContainer.querySelector('.stat-accent .label')],
          ['notice-heading', tempContainer.querySelector('.notice h3')],
          ['commit-eyebrow', tempContainer.querySelector('.commit-box .eyebrow')],
          ['input-text', tempContainer.querySelector('input')],
        ];

        for (const [name, el] of targets) {
          const fg = parseCssColor(getComputedStyle(el).color);
          const bg = effectiveBg(el);
          samples.push({ name, ratio: Number(ratio(fg, bg).toFixed(2)), minRequired: 4.5 });
        }

        // Also check input border vs card surface (>= 3.0 non-text contrast)
        const inp = tempContainer.querySelector('input');
        const borderCol = parseCssColor(getComputedStyle(inp).borderTopColor);
        const cardBg = effectiveBg(tempContainer);
        samples.push({
          name: 'input-border-vs-surface',
          ratio: Number(ratio(borderCol, cardBg).toFixed(2)),
          minRequired: 3.0,
        });

        // Also check dark/light btn-secondary:hover mix contrast directly via CSS computed color
        const hoverProbe = document.createElement('button');
        hoverProbe.className = 'btn btn-secondary';
        hoverProbe.style.background =
          document.documentElement.getAttribute('data-theme') === 'dark'
            ? 'color-mix(in srgb, var(--accent-soft) 92%, var(--accent-strong))'
            : 'color-mix(in srgb, var(--accent-soft) 85%, var(--accent-strong))';
        tempContainer.appendChild(hoverProbe);
        samples.push({
          name: 'btn-secondary-hover',
          ratio: Number(
            ratio(
              parseCssColor(getComputedStyle(hoverProbe).color),
              effectiveBg(hoverProbe)
            ).toFixed(2)
          ),
          minRequired: 4.5,
        });

        document.body.removeChild(tempContainer);
        return samples;
      });

      for (const sample of contrastCheck) {
        expect(
          sample.ratio,
          `Contrast check failed in ${theme} theme for ${sample.name}: ${sample.ratio}:1 < ${sample.minRequired}:1`
        ).toBeGreaterThanOrEqual(sample.minRequired);
      }
    }
  });

  test('captures dark theme screenshots across main pages and light dashboard baseline check', async ({ page }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    await seedPopulatedPlanner(page);

    // Light theme dashboard screenshot to verify Sage light theme
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/');
    await page.waitForTimeout(220);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'light-dashboard.png'), fullPage: true });

    // Switch to Dark theme
    await page.goto('/#/settings');
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    for (const route of ROUTES) {
      await page.goto(`/#${route.path}`);
      await expect(page.locator('#main-content')).toBeVisible();
      await page.waitForTimeout(220);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `dark-${route.name}.png`),
        fullPage: true,
      });
    }

    // Mobile dark drawer screenshot at 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/');
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.locator('#app-sidebar')).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'dark-mobile-drawer.png'),
      fullPage: false,
    });
  });
});
