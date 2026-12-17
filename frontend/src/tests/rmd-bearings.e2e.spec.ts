/**
 * RMD Asset Health, several bearings per gearbox (the plant's sheet, 25 Nov 2026): the Condition trends chart keeps a
 * bar per bearing, grouped by gearbox and numbered B1, B2 … under the axis; the Bearing temp drill-down draws a stand
 * with many bearings as one small chart per part under one legend.
 */
import { test, expect } from '@playwright/test';
const SHOTS = 'test-results/screenshots';

test('Condition trends: a bar per bearing, numbered per gearbox; the drill-down splits a stand by part', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1100 });
    await page.goto('/rmd/asset-health');
    await page.getByRole('button', { name: /Duration/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Select period' });
    // 24 Nov 2026: the plant's first entries with the added bearings.
    await dialog.getByLabel('Start Date').fill('2026-11-24');
    await dialog.getByLabel('End Date').fill('2026-11-24');
    await dialog.getByRole('button', { name: 'Apply' }).click();
    const svg = page.locator('.brb-scroll svg');
    await expect(svg).toBeVisible({ timeout: 60_000 });
    const n = await svg.evaluate((el) => ({ bars: el.querySelectorAll('.brb-bar').length, numbers: el.querySelectorAll('.brb-brg').length, width: Math.round(el.getBoundingClientRect().width) }));
    console.log(w, JSON.stringify(n));
    // Every bearing its own bar; the gearboxes with several are numbered under the axis.
    expect(n.bars).toBeGreaterThan(74);   // 74 was every stand's bearing 1 only
    await expect(svg.locator('.brb-brg', { hasText: 'B5' })).toHaveCount(1);   // the intermill's reduction gear
    await expect(svg.locator('title', { hasText: /^Intermill · Reduction gear B4 NDE/ })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator('.ah-trends .ah-trend').last().screenshot({ path: `${SHOTS}/rmd-bearing-bars-${w}.png` });
  }
  // Drill-down: the intermill as one small chart per part, one legend.
  await page.getByRole('region', { name: 'Condition KPIs' }).getByRole('button', { name: /^Bearing temp/ }).click();
  const d = page.getByRole('dialog');
  await d.getByRole('group', { name: 'Unit' }).getByRole('button', { name: 'Intermill', exact: true }).click();
  await expect(d.locator('.ah-part')).toHaveCount(3);   // flywheel, reduction gear, pinion gear (set 2 has no real entry yet)
  await expect(d.locator('.ah-part-legend')).toContainText('Bearing 5');
  await d.locator('.ah-part-head', { hasText: 'Reduction gear' }).click();
  await expect(d.locator('.ah-part--wide')).toHaveCount(1);
  await d.locator('.ah-trend').last().screenshot({ path: `${SHOTS}/rmd-bearing-trend-parts.png` });
  expect(errors).toEqual([]);
});

/**
 * Continuous stands by rolling size (the plant's sheet, 17 Dec 2026): the 12 Dec Old Continuous entry is 10 mm
 * (Size 1), so OC 5 and 6 — typed 0 — show NA "Not running at 10 mm", never a 0 °C bar or a low reading.
 */
test('a stand not running at the rolling size shows NA, not 0', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const periods: [string, string, string][] = [['1 day', '2026-12-12', '2026-12-12'], ['month', '2026-12-01', '2026-12-17'], ['year', '2026-01-01', '2026-12-17']];
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1100 });
    for (const [name, from, to] of periods) {
      await page.goto('/rmd/asset-health');
      await page.getByRole('button', { name: /Duration/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Select period' });
      await dialog.getByLabel('Start Date').fill(from);
      await dialog.getByLabel('End Date').fill(to);
      await dialog.getByRole('button', { name: 'Apply' }).click();
      const svg = page.locator('.brb-scroll svg');
      await expect(svg).toBeVisible({ timeout: 60_000 });
      await expect(svg.locator('.brb-na')).toHaveCount(2, { timeout: 30_000 });
      await expect(svg.locator('title', { hasText: /^OC stand 5: not running at 10 mm/ })).toHaveCount(1);
      // No bar for OC 5 / 6; OC 1–4 keep theirs.
      await expect(svg.locator('title', { hasText: /^OC stand [56] · / })).toHaveCount(0);
      await expect(svg.locator('title', { hasText: /^OC stand 4 · / }).first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (name === '1 day') {
        // The OC stands are at the chart's right end: scroll there.
        await page.locator('.brb-scroll').evaluate((el) => { el.scrollLeft = el.scrollWidth; });
        await page.locator('.ah-trends .ah-trend').last().screenshot({ path: `${SHOTS}/rmd-bearing-na-${w}.png` });
      }
    }
  }
  // Drill-down: OC 5 and 6 as NA rows, and the rule in the formula box.
  await page.getByRole('region', { name: 'Condition KPIs' }).getByRole('button', { name: /^Bearing temp/ }).click();
  const d = page.getByRole('dialog');
  await expect(d.getByRole('row', { name: /OC stand 5 Not running at 10 mm NA/ })).toHaveCount(1);
  await expect(d.getByRole('row', { name: /OC stand 6 Not running at 10 mm NA/ })).toHaveCount(1);
  await expect(d).toContainText('Old line 8 mm → OC 1–6, 10 mm → OC 1–4');
  // In stand order: OC 4's last reading, then OC 5 NA.
  const order = await d.locator('table tbody tr td:first-child').allInnerTexts();
  expect(order.lastIndexOf('OC stand 4')).toBe(order.indexOf('OC stand 5') - 1);
  await d.getByRole('row', { name: /OC stand 5 Not running/ }).scrollIntoViewIfNeeded();
  await d.screenshot({ path: `${SHOTS}/rmd-bearing-na-drill.png` });
  expect(errors).toEqual([]);
});
