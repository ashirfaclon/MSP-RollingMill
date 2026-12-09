/**
 * HSM Breakdown drill-down split by department (the user, 9 Dec 2026): the ERP's DELAY_HRS beside the daily checklist
 * "HSM Delay Hours (Department wise)" — Electrical, Mechanical, Operation — and "Not split yet" = ERP − the three.
 * The ERP is real (5–7 Dec 2026 Online: 0.15, 0.27, 0.87 h); the checklist reply is made up, in this test only, until
 * the plant has filed the form. Online and Both show the split; Offline keeps the plain ERP view.
 */
import { test, expect, type Page } from '@playwright/test';

const SHOTS = 'test-results/screenshots';
// Made-up checklist: 5 Dec adds up to the ERP's 0.15; 6 Dec not filed; 7 Dec 1.0 h against the ERP's 0.87 (over).
const DELAYS = {
  from: '2026-12-05', to: '2026-12-07', form: 'hsm-checklists/hsm-delay-hours-department-wise',
  logbook: { connection: 'up', message: 'Logbook connected' },
  days: [
    { date: '2026-12-05', electricalHrs: 0.1, mechanicalHrs: 0.05, operationHrs: 0, otherHrs: 0, remarks: null, filledBy: 'A' },
    { date: '2026-12-07', electricalHrs: 0.5, mechanicalHrs: 0.2, operationHrs: 0.2, otherHrs: 0.1, remarks: null, filledBy: 'A' },
  ],
};

const rolling = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /^Rolling:/ }).click();
  await page.getByRole('listbox', { name: 'Rolling' }).getByRole('option', { name }).click();
};

test('Breakdown drill-down: ERP total, the three departments, not split yet — Online and Both; Offline plain', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/api/hsm/delays?**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(DELAYS) }));
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/hsm/visualization');
  await page.getByRole('button', { name: /Duration/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Select period' });
  await dialog.getByLabel('Start Date').fill('2026-12-05');
  await dialog.getByLabel('End Date').fill('2026-12-07');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  const strip = page.getByRole('region', { name: 'Headline KPIs' });
  const d = page.getByRole('dialog', { name: 'Breakdown · ERP log sheet' });
  const table = d.getByRole('table', { name: 'Breakdown by period' });

  for (const tab of ['Online', 'Both']) {
    await rolling(page, tab);
    await strip.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await expect(table.locator('thead th')).toHaveText(['Period', 'Breakdown (h)', 'Electrical (h)', 'Mechanical (h)', 'Operation (h)', 'Others (h)', 'Not split yet (h)', 'Production (MT)'], { timeout: 60_000 });
    const row = (label: RegExp) => table.locator('tbody tr', { has: page.locator('td:first-child', { hasText: label }) }).locator('td');
    await expect(row(/^5 Dec/).nth(1)).toHaveText('0.15');
    await expect(row(/^5 Dec/).nth(6)).toHaveText('0');
    await expect(row(/^6 Dec/).nth(2)).toHaveText('—');
    await expect(row(/^6 Dec/).nth(6)).toHaveText('0.27');
    await expect(row(/^7 Dec/).nth(5)).toHaveText('0.1');
    await expect(row(/^7 Dec/).nth(6)).toHaveText('-0.13');
    await expect(row(/^7 Dec/).nth(6)).toHaveClass(/v-warn/);
    const foot = table.locator('tfoot td');
    await expect(foot.nth(1)).toHaveText('1.29');
    await expect(foot.nth(2)).toHaveText('0.6');
    await expect(foot.nth(3)).toHaveText('0.25');
    await expect(foot.nth(4)).toHaveText('0.2');
    await expect(foot.nth(5)).toHaveText('0.1');
    await expect(foot.nth(6)).toHaveText('0.14');
    await expect(d.locator('.pd-stats')).toContainText('2 of 3');
    await expect(d).toContainText('HSM Delay Hours (Department wise)');
    expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${tab}: nothing spills sideways`).toBe(true);
    await page.waitForTimeout(800);
    await d.screenshot({ path: `${SHOTS}/hsm-breakdown-split-${tab.toLowerCase()}.png` });
    await page.keyboard.press('Escape');
  }

  await rolling(page, 'Offline');
  await strip.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await expect(table.locator('thead')).not.toContainText('Electrical');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('live: the real checklist form — the plant\'s first real entry (8 Dec: Electrical 0.9 h, Others not filled) shows; the test entry is left out', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const replies: number[] = [];
  page.on('response', (r) => { if (r.url().includes('/api/hsm/delays')) replies.push(r.status()); });
  await page.goto('/hsm/visualization');
  await page.getByRole('button', { name: /Duration/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Select period' });
  await dialog.getByLabel('Start Date').fill('2026-12-06');
  await dialog.getByLabel('End Date').fill('2026-12-08');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await rolling(page, 'Online');
  await page.getByRole('region', { name: 'Headline KPIs' }).getByRole('button', { name: 'Breakdown', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Breakdown · ERP log sheet' });
  await expect(d.getByRole('table', { name: 'Breakdown by period' }).locator('thead')).toContainText('Electrical (h)', { timeout: 60_000 });
  await expect.poll(() => replies, { timeout: 30_000 }).toContain(200);
  await expect(d.locator('.v-warn', { hasText: /checklist|Logbook/i })).toHaveCount(0);
  await expect(d.locator('.pd-stats')).toContainText('1 of 3');
  const row8 = d.getByRole('table', { name: 'Breakdown by period' }).locator('tbody tr', { hasText: /^8 Dec/ }).locator('td');
  await expect(row8.nth(2)).toHaveText('0.9');   // Electrical
  await expect(row8.nth(5)).toHaveText('—');     // Others: the entry was filed without it — blank, not 0
  expect(errors).toEqual([]);
});
