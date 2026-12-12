/**
 * Loaders (the user, 12 Dec 2026: "put a better loader … do this for all loaders"; after MSP Pellet's skeleton rows and
 * running bar): with the server slowed on purpose, each screen shows the shape of what is coming — never a bare
 * "Loading…" line — and the real content replaces it. Screenshots of each loader for review.
 */
import { test, expect, type Page } from '@playwright/test';
const SHOTS = 'test-results/screenshots';
test.use({ timezoneId: 'Asia/Kolkata' });

/** Hold every request matching `pattern` for `ms` before it goes to the server. */
const slow = (page: Page, pattern: string, ms: number) =>
  page.route(pattern, async (route) => { await new Promise((r) => setTimeout(r, ms)); await route.continue(); });

test('Loaders: app opening, Reports, Alerts, conversion cost — the shape of the content, then the content', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 860 });

  // App opening: logo, name, running bar — while IOsense signs the reader in.
  await slow(page, '**/api/auth/session', 2500);
  await page.goto('/rmd/reports');
  const app = page.locator('.app-loader');
  await expect(app).toBeVisible();
  await expect(app.locator('img[alt="MSP Steel"]')).toBeVisible();
  await expect(app).not.toContainText('Loading…');
  await page.screenshot({ path: `${SHOTS}/loader-app.png` });

  // Reports: the library's shape in grey and the steps, each ticking off; then the library.
  await slow(page, '**/api/reports/rmd/catalogue', 4000);
  const f = page.frameLocator('iframe.rep-frame');
  await expect(f.locator('#brBoot .bk-steps li[data-s="cat"].on')).toBeVisible({ timeout: 30_000 });
  await expect(f.locator('#brBoot .bk-steps li[data-s="cfg"].ok')).toBeVisible();
  await expect(f.locator('#brBoot .bk-card')).toHaveCount(8);
  await page.screenshot({ path: `${SHOTS}/loader-reports.png` });
  await expect(f.locator('#brBoot')).toBeHidden({ timeout: 120_000 });
  await expect(f.locator('.card').first()).toBeVisible();

  // Alerts: skeleton rows in both tables until the first answer.
  await slow(page, '**/api/alerts/rmd*', 3000);
  await page.goto('/rmd/alerts');
  await expect(page.locator('.skel-table')).toHaveCount(2, { timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/loader-alerts.png` });
  await expect(page.locator('.skel-table')).toHaveCount(0, { timeout: 60_000 });

  // RMD conversion cost: the table's rows in grey, then the table.
  await slow(page, '**/api/rmd/costing*', 3000);
  await page.goto('/rmd/condition-analytics');
  const cost = page.locator('.rm-panel', { hasText: 'Conversion cost' });
  await expect(cost.locator('.skel-table')).toBeVisible({ timeout: 30_000 });
  await cost.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/loader-costing.png` });
  await expect(cost.locator('.skel-table')).toHaveCount(0, { timeout: 60_000 });
  await expect(cost.locator('table').first()).toBeVisible();

  expect(errors).toEqual([]);
});
