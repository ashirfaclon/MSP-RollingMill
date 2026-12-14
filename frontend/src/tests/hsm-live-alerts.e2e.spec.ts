/**
 * HSM live alerts (the plant's sheet "ISSUE HSM", 14 Dec 2026): each stand's roll force and motor current, alert above
 * the plant's numbers; the finishing stand temperature, alert below 930 °C. Editable in Settings → Limits; the Alerts
 * tab has a rule for each. Nothing is saved here — the settings store is shared with the live dashboard.
 */
import { test, expect } from '@playwright/test';
const SHOTS = 'test-results/screenshots';

test('HSM Settings: roll force, motor current per stand and the finishing temperature, the plant\'s values', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/hsm/visualization');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'HSM · Settings' });
  await drawer.getByRole('tab', { name: 'Limits' }).click();

  const force = drawer.getByRole('table', { name: 'Roll force (live) limits' });
  const cur = drawer.getByRole('table', { name: 'Motor current (live) limits' });
  const temp = drawer.getByRole('table', { name: 'Billet temperature (live) limits' });
  await expect(force).toBeVisible({ timeout: 60_000 });
  await expect(force.locator('tbody tr')).toHaveCount(11);
  await expect(cur.locator('tbody tr')).toHaveCount(11);
  await expect(temp.locator('tbody tr')).toHaveCount(1);
  await expect(force.getByLabel('F1 maximum (t)')).toHaveValue('310');
  await expect(cur.getByLabel('R1 maximum (A)')).toHaveValue('756');
  await expect(cur.getByLabel('F6 maximum (A)')).toHaveValue('2160');
  await expect(temp.getByLabel('Finishing stand minimum (°C)')).toHaveValue('930');
  await force.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/hsm-live-limits.png` });
  await temp.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/hsm-live-limits-temp.png` });

  // The Alerts tab: a rule per limit; roll force and current raise on one minute's peak, the temperature after 2 minutes.
  await drawer.getByRole('tab', { name: 'Alerts' }).click();
  const rule = (id: string) => drawer.locator(`[id="al-limit:${id}"]`);
  await expect(rule('live-force-r2')).toContainText('Limit max 345 t', { timeout: 60_000 });
  await expect(rule('live-force-r2')).toContainText('R2 — roll force');
  await expect(rule('live-current-r1')).toContainText('R1 — motor current');
  await expect(rule('live-finishing-temp')).toContainText('Finishing stand — billet temperature');
  await expect(rule('live-finishing-temp')).toContainText('Limit min 930 °C');
  await expect(rule('live-force-r2').getByRole('textbox').first()).toHaveAttribute('placeholder', '1');
  await expect(rule('live-finishing-temp').getByRole('textbox').first()).toHaveAttribute('placeholder', '2');
  await rule('live-force-r1').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/hsm-live-alert-rules.png` });

  expect(errors).toEqual([]);
});
