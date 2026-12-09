/**
 * RMD motor current and RPM, every stored reading (the plant, 9 Dec 2026: "minute-wise — show every second"). Influx
 * keeps a reading about every 10 s; the Asset Health motor current drill-down opens on the last hour of them, not
 * averaged, with 15 min / 1 h / 6 h (one drive) and the per-minute Period view; Current or RPM. Real historian.
 */
import { test, expect } from '@playwright/test';
const SHOTS = 'test-results/screenshots';

test('motor current / RPM: every ~10 s reading over 15 min, 1 h, 6 h (one drive); Period keeps the per-minute view', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const motorCalls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/rmd/motors')) motorCalls.push(r.url()); });
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/rmd/asset-health');
  const cards = page.getByRole('main').getByRole('region', { name: 'Condition KPIs' });
  await cards.getByRole('button', { name: 'Motor current', exact: true }).click();
  const dc = page.getByRole('dialog', { name: /· motor (current|RPM)$/ });
  const win = dc.getByRole('group', { name: 'Window' });
  await expect(win.getByRole('button')).toHaveText(['15 min', '1 h', '6 h', 'Period']);
  await expect(win.getByRole('button', { name: '1 h' })).toHaveAttribute('aria-pressed', 'true');
  // Every reading as stored: about every 10 s.
  await expect(dc.locator('.pd-stats')).toContainText(/every 1\d s/, { timeout: 60_000 });
  await expect(dc.getByRole('img', { name: /every stored reading over the last 1 h/ })).toBeVisible();
  const readings = async () => Number((await dc.locator('.ah-cur-head .num').innerText()).match(/^(\d+) readings/)?.[1] ?? 0);
  expect(await readings()).toBeGreaterThan(300);   // an hour at ~10 s ≈ 360
  await page.waitForTimeout(800);
  await dc.screenshot({ path: `${SHOTS}/rmd-motor-1h-current.png` });

  // RPM.
  await dc.getByRole('group', { name: 'Reading' }).getByRole('button', { name: 'RPM' }).click();
  await expect(page.getByRole('dialog', { name: /· motor RPM$/ })).toBeVisible();
  await expect(dc.getByRole('img', { name: /motor rpm, every stored reading/ })).toBeVisible({ timeout: 60_000 });

  // 15 min, then 6 h for the drive picked only.
  await win.getByRole('button', { name: '15 min' }).click();
  await expect.poll(readings, { timeout: 60_000 }).toBeLessThan(100);
  await win.getByRole('button', { name: '6 h' }).click();
  await expect.poll(readings, { timeout: 60_000 }).toBeGreaterThan(1500);   // 6 h at ~10 s ≈ 2,160
  expect(motorCalls.some((u) => /minutes=360&drive=/.test(u))).toBe(true);
  await page.waitForTimeout(800);
  await dc.screenshot({ path: `${SHOTS}/rmd-motor-6h-rpm.png` });

  // Period: the per-minute health view, current only.
  await win.getByRole('button', { name: 'Period' }).click();
  await expect(dc.getByRole('group', { name: 'Reading' })).toHaveCount(0);
  await expect(dc.getByRole('region', { name: 'Formula' })).toContainText('a minute counts when the drive ran all of it', { timeout: 90_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
