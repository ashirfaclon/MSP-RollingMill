/**
 * LSM and RMS costing on Condition Analytics (the user, 12 Dec 2026: the conversion cost panel "like rmd and hsm"):
 * each mill's costing sheet replaces the CA inputs — cards Actual rate · Specific energy · Conversion cost · Power cost
 * · Losses cost in one row, the sheet as a table, the month-by-month drill-down, Edit costing. November 2026 is saved
 * from each plant sheet (the user asked); its figures are read from the API here, never written into the test (the
 * costing stays out of git). Edit costing's save is caught: the test writes nothing.
 */
import { test, expect, type Page } from '@playwright/test';
const S = 'test-results/screenshots';
const API = 'http://localhost:8521/api';

const strip = (page: Page) => page.getByRole('region', { name: 'Condition KPIs' });
const card = (page: Page, name: string) => strip(page).locator('.rm-card', { hasText: name });
const num = (s: string) => Number(s.replace(/[^\d.−-]/g, '').replace('−', '-'));
const preset = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /Duration/ }).click();
  await page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name, exact: true }).click();
  const apply = page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: 'Apply' });
  if (await apply.isVisible().catch(() => false)) await apply.click();
};
const range = async (page: Page, from: string, to: string) => {
  await page.getByRole('button', { name: /Duration/ }).click();
  const d = page.getByRole('dialog', { name: 'Select period' });
  await d.getByLabel('Start Date').fill(from);
  await d.getByLabel('End Date').fill(to);
  await d.getByRole('button', { name: 'Apply' }).click();
};

const MILLS = [
  { mill: 'lsm', fields: 18, rows: ['Production (billet)', 'Burning loss', 'Short length', 'End cut', 'Miss roll', 'F. end cut', 'Power', 'Spares & stores', 'Contract workers', 'H.O.', 'Sales commission', 'Total expenses'] },
  { mill: 'rms', fields: 16, rows: ['Production (billet)', 'Burning loss', 'End cut', 'F. end cut', 'Miss roll', 'Power', 'Spares & stores', 'Salary to employees', 'Admin', 'Admin / corporate electrical', 'Automobile', 'Sales commission', 'Total expenses'] },
] as const;

for (const m of MILLS) {
  const MILL = m.mill.toUpperCase();

  test(`${MILL}: five cards in one row, the sheet panel, the old CA costing gone — both widths, a day and a year`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    for (const w of [1366, 1920]) {
      await page.setViewportSize({ width: w, height: 1000 });
      await page.goto(`/${m.mill}/condition-analytics`);
      for (const p of ['Today', 'Current Year']) {
        await preset(page, p);
        await expect(strip(page).locator('.rm-card-label:not([aria-hidden="true"] *)'))
          .toHaveText([/^Actual rate/, /^Specific energy/, /^Conversion cost/, /^Power cost/, /^Losses cost/]);
        await expect(page.getByRole('table', { name: `${MILL} conversion cost sheet` })).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText('Matched-run performance')).toHaveCount(0);
        await expect(page.getByText('Costing & impact')).toHaveCount(0);
        await expect(page.getByText('Output opportunity')).toHaveCount(0);
        const tops = await strip(page).locator('.rm-card').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
        expect(new Set(tops).size, `${w} ${p} one row`).toBe(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.screenshot({ path: `${S}/${m.mill}-costing-${w}-${p.replace(' ', '')}.png`, fullPage: true });
      }
    }
    expect(errors).toEqual([]);
  });

  test(`${MILL} November 2026 (saved from the plant's sheet): cards, sheet, drill-down and Edit costing as the API`, async ({ page }) => {
    test.setTimeout(180_000);
    const report = await (await page.request.get(`${API}/${m.mill}/costing?from=2026-11-01&to=2026-11-30`)).json();
    const saved = await (await page.request.get(`${API}/forms/${m.mill}/costing?month=2026-11`)).json();
    expect(report.missing).toEqual([]);
    expect(saved.saved).toBe(true);
    const t = report.totals;

    await page.setViewportSize({ width: 1366, height: 1000 });
    await page.goto(`/${m.mill}/condition-analytics`);
    await range(page, '2026-11-01', '2026-11-30');
    const value = (name: string) => card(page, name).locator('.rm-card-value');
    await expect.poll(async () => num(await value('Conversion cost').innerText()), { timeout: 60_000 }).toBeCloseTo(t.conversionPerMt, 1);
    expect(num(await value('Power cost').innerText())).toBeCloseTo(t.powerPerMt, 1);
    expect(num(await value('Losses cost').innerText())).toBeCloseTo(t.lossPerMt, 1);

    // The sheet: every row the plant's sheet has, F. end cut from the ERP's REJECT_MT.
    const sheet = page.getByRole('table', { name: `${MILL} conversion cost sheet` });
    for (const row of m.rows) await expect(sheet.locator('tr', { hasText: row }).first()).toBeVisible();
    const fec = report.lines.find((l: { key: string }) => l.key === 'frontEndCut');
    await expect(sheet.locator('tr', { hasText: 'F. end cut' })).toContainText(fec.qty.toFixed(2));
    if (report.powerGaps.length) await expect(page.getByText(/Power Consumption Record: \d+ of \d+ days in Nov 2026/)).toBeVisible();
    await sheet.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${S}/${m.mill}-costing-nov-sheet.png`, fullPage: true });

    await card(page, 'Conversion cost').click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('table', { name: 'Costing month by month' }).locator('tbody tr')).toHaveCount(1);
    await expect(drawer).toContainText('Nov 2026');
    await expect(drawer.getByRole('region', { name: 'Data source' })).toContainText('(F. end cut)');
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${S}/${m.mill}-costing-nov-drawer.png` });
    await page.keyboard.press('Escape');

    // Edit costing: November as saved; Save caught — nothing written.
    let posted: unknown = null;
    await page.route(`**/api/forms/${m.mill}/costing`, (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      posted = r.request().postDataJSON();
      return r.fulfill({ json: { ok: true, form: `ca-inputs__${m.mill}-costing`, entries: 1 } });
    });
    await page.getByRole('button', { name: 'Edit costing' }).click();
    const form = page.getByRole('dialog', { name: `${MILL} · Edit costing` });
    await form.locator('input[type="month"]').fill('2026-11');
    await expect(form.locator('.ck-group .ck-f')).toHaveCount(m.fields);
    await expect(form.getByLabel('Billet (production)')).toHaveValue(String(saved.values.productionRate));
    await expect(form.getByLabel('Power rate (₹ per kWh)')).toHaveValue(String(saved.values.powerRate));
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${S}/${m.mill}-costing-edit.png` });
    await form.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(() => posted).not.toBeNull();
    expect((posted as { month: string }).month).toBe('2026-11');
  });
}
