/**
 * HSM costing on Condition Analytics (the user, 7 Dec 2026): the plant's conversion cost sheet replaces the CA
 * inputs on HSM — cards Actual rate · Specific energy · Conversion cost · Power cost · Total expenses in one row,
 * the sheet as a table, the month-by-month drill-down, Edit costing. The filled case is a made-up month worked by the
 * backend's own functions (hsm-costing-sample.json) — never the plant's costing (kept out of git, the user).
 */
import { test, expect, type Page } from '@playwright/test';
import fixture from './hsm-costing-sample.json';
const S = 'test-results/screenshots';

const strip = (page: Page) => page.getByRole('region', { name: 'Condition KPIs' });
const card = (page: Page, name: string) => strip(page).locator('.rm-card', { hasText: name });
const period = async (page: Page, preset: string) => {
  await page.getByRole('button', { name: /Duration/ }).click();
  await page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: preset, exact: true }).click();
  const apply = page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: 'Apply' });
  if (await apply.isVisible().catch(() => false)) await apply.click();
};

test('real: five cards in one row, the sheet panel, the old CA costing gone — both widths, a day and a year', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/hsm/condition-analytics');
    for (const preset of ['Today', 'Current Year']) {
      await period(page, preset);
      await expect(strip(page).locator('.rm-card-label:not([aria-hidden="true"] *)'))
        .toHaveText([/^Actual rate/, /^Specific energy/, /^Conversion cost/, /^Power cost/, /^Total expenses/]);
      await expect(page.getByRole('table', { name: 'HSM conversion cost sheet' })).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('Matched-run performance')).toHaveCount(0);
      await expect(page.getByText('Costing & impact')).toHaveCount(0);
      const tops = await strip(page).locator('.rm-card').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(tops).size, `${w} ${preset} one row`).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${S}/hsm-costing-real-${w}-${preset.replace(' ', '')}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('a filled month (made-up figures): cards, table, drill-down, Edit costing', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/hsm/costing?**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture.report) }));
  await page.route('**/api/forms/hsm/costing?**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture.saved) }));
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/hsm/condition-analytics');
  await expect(card(page, 'Conversion cost').locator('.rm-card-value')).toHaveText(/^2,348\s*₹\/MT$/);
  await expect(card(page, 'Power cost').locator('.rm-card-value')).toHaveText(/^708\s*₹\/MT$/);
  await expect(card(page, 'Total expenses').locator('.rm-card-value')).toHaveText(/^42,348\s*₹\/MT$/);

  const sheet = page.getByRole('table', { name: 'HSM conversion cost sheet' });
  await expect(sheet.locator('tr', { hasText: 'Burning loss' })).toContainText('390');
  await expect(sheet.locator('tr', { hasText: 'Power (mill)' })).toContainText('80');
  await expect(sheet.locator('tr', { hasText: 'Total power' })).toContainText('708');
  await expect(sheet.locator('tr', { hasText: 'Conversion cost' })).toContainText('2,348');
  await expect(sheet).not.toContainText('Capex');   // removed from the sheet (the user, 9 Dec 2026)
  await sheet.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${S}/hsm-costing-sample-sheet.png`, fullPage: true });

  await card(page, 'Conversion cost').click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('table', { name: 'Costing month by month' }).locator('tbody tr')).toHaveCount(1);
  await expect(drawer).toContainText('Sep 2026');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${S}/hsm-costing-sample-drawer.png` });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Edit costing' }).click();
  const form = page.getByRole('dialog');
  await form.locator('input[type="month"]').fill('2026-09');
  await expect(form.getByLabel('Burning loss')).toHaveValue('39000');
  await expect(form.getByLabel('Power rate (₹ per kWh)')).toHaveValue('6');
  await expect(form.getByLabel('Contract workers')).toHaveValue('2000000');
  await expect(form).toContainText('Last saved by test@example.com');
  await expect(form).not.toContainText('Capex');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${S}/hsm-costing-edit.png` });
});
