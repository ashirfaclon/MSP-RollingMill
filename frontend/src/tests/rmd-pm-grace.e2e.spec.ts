/**
 * RMD PM on time with 7 days to close a PM in the ERP (the user, 12 Dec 2026: "the entry in ERP is done late"): the
 * card and its drill-down — a Pending figure and column, the rule in the formula. LSM keeps the strict rule (no
 * Pending). Real ERP; figures checked loosely as they move daily.
 */
import { test, expect, type Page } from '@playwright/test';
const SHOTS = 'test-results/screenshots';

const period = async (page: Page, from: string, to: string) => {
  await page.getByRole('button', { name: /Duration/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Select period' });
  await dialog.getByLabel('Start Date').fill(from);
  await dialog.getByLabel('End Date').fill(to);
  await dialog.getByRole('button', { name: 'Apply' }).click();
};

test('RMD PM on time: 7-day window, pending shown; LSM unchanged', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/rmd/asset-health');
    await period(page, `${today.slice(0, 7)}-01`, today);
    const card = page.locator('.rm-card', { hasText: 'PM on time' }).first();
    await expect(card.locator('.rm-card-value')).toHaveText(/\d/, { timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await card.screenshot({ path: `${SHOTS}/rmd-pm-grace-card-${w}.png` });
  }
  await page.locator('.rm-card', { hasText: 'PM on time' }).first().click();
  const d = page.getByRole('dialog', { name: /ERP PM/ });
  await expect(d.locator('.pd-stats')).toContainText('Pending');
  await expect(d.locator('.pd-stats')).toContainText('within 7 days');
  await expect(d.getByRole('table', { name: 'PM due per month' }).locator('thead')).toContainText('Pending');
  await expect(d).toContainText('PM done within 7 days of its due date');
  await page.waitForTimeout(600);
  await d.screenshot({ path: `${SHOTS}/rmd-pm-grace-drawer.png` });
  await page.keyboard.press('Escape');

  await page.goto('/lsm/asset-health');
  await period(page, `${today.slice(0, 7)}-01`, today);
  const lsm = page.locator('.rm-card', { hasText: 'PM on time' }).first();
  await expect(lsm.locator('.rm-card-value')).toHaveText(/\d|NA/, { timeout: 60_000 });
  await lsm.click();
  const l = page.getByRole('dialog', { name: /ERP PM/ });
  await expect(l.getByRole('table', { name: 'PM due per month' })).toBeVisible({ timeout: 30_000 });
  await expect(l.getByRole('table', { name: 'PM due per month' }).locator('thead')).not.toContainText('Pending');
  await expect(l).toContainText('PM done by its due date');
  expect(errors).toEqual([]);
});
