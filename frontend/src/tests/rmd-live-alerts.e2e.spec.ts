/**
 * RMD live current and speed alerts (the plant's sheet "Electrical Alerts RPM And Current", 12 Dec 2026): every Mill
 * Mimic machine has its own armature current and speed limit in Settings → Limits, editable there; the Alerts tab has
 * a rule for each. Nothing is saved here — the settings store is shared with the live dashboard.
 */
import { test, expect } from '@playwright/test';
const SHOTS = 'test-results/screenshots';

test('RMD Settings: a live current and speed limit per Mill Mimic machine, the plant\'s values', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/rmd/visualization');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'RMD · Settings' });
  await drawer.getByRole('tab', { name: 'Limits' }).click();

  const cur = drawer.getByRole('table', { name: 'Armature current (live) limits' });
  const rpm = drawer.getByRole('table', { name: 'Motor speed (live) limits' });
  await expect(cur).toBeVisible({ timeout: 60_000 });
  await expect(cur.locator('tbody tr')).toHaveCount(24);
  await expect(rpm.locator('tbody tr')).toHaveCount(24);
  await expect(drawer.getByLabel('Line 1 · S1 maximum (A)').first()).toHaveValue('736');
  await expect(drawer.getByLabel('Line 1 · FS maximum (rpm)')).toHaveValue('360');
  await expect(drawer.getByLabel('Line 2 · CS maximum (A)')).toHaveValue('112');
  await cur.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/rmd-live-limits.png` });

  // The Alerts tab: a rule per limit, each able to fire.
  await drawer.getByRole('tab', { name: 'Alerts' }).click();
  await expect(drawer.locator('[id="al-limit:live-current-l1-s1"]')).toContainText('Limit max 736 A', { timeout: 60_000 });
  await expect(drawer.locator('[id="al-limit:live-rpm-l2-tb2"]')).toContainText('Limit max 2000 rpm');
  // Named machine + what; 2 readings (minutes) in a row by default.
  await expect(drawer.locator('[id="al-limit:live-current-l1-s1"]')).toContainText('Line 1 · S1 — armature current');
  await expect(drawer.locator('[id="al-limit:live-rpm-l1-s1"]')).toContainText('Line 1 · S1 — speed');
  await expect(drawer.locator('[id="al-limit:live-current-l1-s1"]').getByRole('textbox').first()).toHaveAttribute('placeholder', '2');
  await drawer.locator('[id="al-limit:live-current-l1-s1"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/rmd-live-alert-rules.png` });

  expect(errors).toEqual([]);
});
