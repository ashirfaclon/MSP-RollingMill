/**
 * RMD costing on Condition Analytics (the user, 7 Dec 2026; the plant's notes on each row, 9 Dec 2026): the plant's conversion cost sheet replaces the CA inputs
 * on RMD — cards Actual rate (Online / Offline only — not under Both, the user 8 Dec 2026) · Specific energy ·
 * Conversion cost · Power cost · Losses cost in one row; the sheet's
 * Online / Offline / Online + Offline column on the matching tab; drill-down; Edit costing. The filled case is a
 * made-up month worked by the backend's own functions (rmd-costing-sample.json) — never the plant's costing.
 */
import { test, expect, type Page } from '@playwright/test';
import fixture from './rmd-costing-sample.json';
const S = 'test-results/screenshots';

const strip = (page: Page) => page.getByRole('region', { name: 'Condition KPIs' });
const card = (page: Page, name: string) => strip(page).locator('.rm-card', { hasText: name });
const rolling = async (page: Page, name: 'Online' | 'Offline' | 'Both') => {
  await page.locator('.topbar').getByRole('button', { name: /^Rolling: / }).click();
  await page.getByRole('listbox', { name: 'Rolling' }).getByRole('option', { name }).click();
};
const period = async (page: Page, preset: string) => {
  await page.getByRole('button', { name: /Duration/ }).click();
  await page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: preset, exact: true }).click();
  const apply = page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: 'Apply' });
  if (await apply.isVisible().catch(() => false)) await apply.click();
};

test('real: one row of cards on every tab (no Actual rate under Both), the sheet panel, the old CA costing gone — both widths, a day and a year', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/rmd/condition-analytics');
    for (const preset of ['Today', 'Current Year']) {
      await period(page, preset);
      for (const tab of ['Online', 'Offline', 'Both'] as const) {
        await rolling(page, tab);
        const costCards = [/^Specific energy/, /^Conversion cost/, /^Power cost/, /^Losses cost/];
        await expect(strip(page).locator('.rm-card-label:not([aria-hidden="true"] *)'))
          .toHaveText(tab === 'Both' ? costCards : [/^Actual rate/, ...costCards]);
        await expect(page.getByRole('table', { name: 'RMD conversion cost sheet' })).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText('Matched-run performance')).toHaveCount(0);
        await expect(page.getByText('Costing & impact')).toHaveCount(0);
        // One row: every card's top within a few px (the Specific energy card can sit 1 px off by rounding).
        await expect.poll(async () => {
          const tops = await strip(page).locator('.rm-card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
          return Math.max(...tops) - Math.min(...tops) <= 4;
        }, { message: `${w} ${preset} ${tab} one row`, timeout: 15_000 }).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
      await page.screenshot({ path: `${S}/rmd-costing-real-${w}-${preset.replace(' ', '')}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('a filled month (made-up figures): each tab its column, drill-down, Edit costing', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/rmd/costing?**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture.report) }));
  await page.route('**/api/forms/rmd/costing?**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture.saved) }));
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/rmd/condition-analytics');
  const sheet = page.getByRole('table', { name: 'RMD conversion cost sheet' });

  await rolling(page, 'Online');
  await expect(card(page, 'Conversion cost').locator('.rm-card-value')).toHaveText(/^2,457\.37\s*₹\/MT$/);
  await expect(card(page, 'Power cost').locator('.rm-card-value')).toHaveText(/^600\s*₹\/MT$/);
  await expect(card(page, 'Losses cost').locator('.rm-card-value')).toHaveText(/^432\.37\s*₹\/MT$/);
  // Only what the plant's sheet has: Particular · Mt · % · Cost/Mt (the user, 9 Dec 2026).
  await expect(sheet.locator('thead th')).toHaveText(['Particular', 'Mt', '%', 'Cost/Mt']);
  await expect(sheet.getByRole('row', { name: /^Salary/ }).locator('td').last()).toHaveText('500');
  // Losses ÷ billet consumption (8,280 MT): miss roll 40 MT → 0.48 %, ₹ 2,40,000 → 28.99 ₹/MT.
  await expect(sheet.getByRole('row', { name: /^Miss roll/ })).toContainText('0.48 %');
  await expect(sheet.getByRole('row', { name: /^Miss roll/ }).locator('td').last()).toHaveText('28.99');
  await expect(sheet.getByRole('row', { name: /^Billet Consumption/ })).toContainText('8,280');
  await expect(sheet.getByRole('row', { name: /^Power Consumption/ }).locator('td').nth(1)).toHaveText('100');   // kWh/MT, as the sheet
  await expect(sheet.getByRole('row', { name: /^Power Consumption/ }).locator('td').last()).toHaveText('600');
  for (const gone of ['Losses', 'Power', 'Other costs']) await expect(sheet.getByRole('row', { name: gone, exact: true })).toHaveCount(0);
  await expect(sheet.getByRole('row', { name: /^Sales Commission/ }).locator('td').last()).toHaveText('400');
  // The rate typed in Edit costing, in the Mt column (the plant, 16 Dec 2026).
  await expect(sheet.getByRole('row', { name: /^Sales Commission/ }).locator('td').nth(1)).toHaveText('₹400/MT');
  await expect(sheet.getByRole('row', { name: /^PCI Cost/ }).locator('td').last()).toHaveText('');   // Offline only: blank on Online
  await sheet.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${S}/rmd-costing-sample-online.png`, fullPage: true });

  await rolling(page, 'Offline');
  await expect(card(page, 'Conversion cost').locator('.rm-card-value')).toHaveText(/^3,601\.73\s*₹\/MT$/);
  // Coal: 200 MT × ₹10,000 ÷ 2,000 MT = 1,000 ₹/MT. Just "Coal Consumption" — no "@… kg" (the plant, 16 Dec 2026).
  await expect(sheet.locator('tbody tr', { hasText: 'Coal Consumption' }).locator('td').first()).toHaveText('Coal Consumption');
  await expect(sheet.getByRole('row', { name: /^Coal Consumption/ }).locator('td').last()).toHaveText('1,000');
  await expect(sheet.getByRole('row', { name: /^Sales Commission/ }).locator('td').last()).toHaveText('500');
  await expect(sheet.getByRole('row', { name: /^Sales Commission/ }).locator('td').nth(1)).toHaveText('₹500/MT');
  await expect(sheet.getByRole('row', { name: /^Salary/ }).locator('td').last()).toHaveText('');   // Online only: blank here, as the sheet

  await rolling(page, 'Both');
  await expect(card(page, 'Conversion cost').locator('.rm-card-value')).toHaveText(/^2,686\.45\s*₹\/MT$/);
  await expect(sheet.getByRole('row', { name: /^Finish Production/ })).toContainText('10,000');
  // Both: the two typed rates, not the commission spread over both productions.
  await expect(sheet.getByRole('row', { name: /^Sales Commission/ }).locator('td').nth(1)).toHaveText('Online ₹400/MT · Offline ₹500/MT');

  await card(page, 'Conversion cost').click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('table', { name: 'Costing month by month' }).locator('tbody tr')).toHaveCount(1);
  await expect(drawer).toContainText('Jul 2026');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${S}/rmd-costing-sample-drawer.png` });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Edit costing' }).click();
  const form = page.getByRole('dialog');
  await form.locator('input[type="month"]').fill('2026-07');
  // One rate per row for both rollings: no Online / Offline rate groups, no typed kWh/MT.
  await expect(form.getByRole('region', { name: 'Loss rates · ₹ per MT' }).getByLabel('Burning loss')).toHaveValue('30000');
  await expect(form.getByLabel('Chip off')).toHaveValue('4000');
  await expect(form.getByLabel('Coal rate (₹ per MT of coal)')).toHaveValue('10000');
  await expect(form.getByLabel('Salary — Online')).toHaveValue('4000000');
  // Sales commission: one rate for Online, one for Offline (the user, 9 Dec 2026).
  const sales = form.getByRole('region', { name: 'Sales commission / Bandhan · ₹ per MT' });
  await expect(sales.getByLabel('Online')).toHaveValue('400');
  await expect(sales.getByLabel('Offline')).toHaveValue('500');
  await expect(form).not.toContainText('Online · rates');
  await expect(form).not.toContainText('kWh per MT');
  await expect(form).toContainText('Last saved by test@example.com');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${S}/rmd-costing-edit.png` });
});
