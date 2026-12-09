/**
 * RMD Finished stock with the plant's miss roll items (9 Dec 2026, "please add in finished stock"; then "no separate
 * rows — miss roll under 8 mm … 32 mm"): each size one row, its miss roll the violet end of the same bar, counted in
 * the total; the card says how much of it is miss roll. Real ERP, stock at the end of 8 Dec 2026: bars 1,858.94 +
 * miss roll 102.63 = 1,961.57 MT (rounded per size).
 */
import { test, expect, type Page } from '@playwright/test';
const SHOTS = 'test-results/screenshots';

const endOn = async (page: Page, day: string) => {
  await page.getByRole('button', { name: /Duration/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Select period' });
  await dialog.getByLabel('Start Date').fill(day);
  await dialog.getByLabel('End Date').fill(day);
  await dialog.getByRole('button', { name: 'Apply' }).click();
};

test('RMD stock: miss roll within each size row, in the total, on the card and in its drill-down — both widths', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const panel = page.locator('section.panel', { hasText: 'Finished stock by size' });
  const card = page.locator('.rm-card', { hasText: 'Finished stock' }).first();
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/rmd/visualization');
    await endOn(page, '2026-12-08');
    await expect(panel.locator('.rm-sizes-total b')).toHaveText('1,961.57 MT', { timeout: 60_000 });
    // Seven sizes, no separate miss roll rows; largest first.
    await expect(panel.locator('.rm-size-name')).toHaveText(['10 mm', '8 mm', '16 mm', '12 mm', '32 mm', '25 mm', '20 mm']);
    // 10 mm: 504.39 bars + 24.94 miss roll = 529.33 MT, the miss roll the violet end of the bar.
    const ten = panel.locator('.rm-size', { hasText: '10 mm' });
    await expect(ten.locator('.rm-size-total')).toHaveText('529.33 MT');
    await expect(ten.locator('.rm-tone--subprime')).toHaveCount(1);
    await expect(ten).toHaveAttribute('title', 'TMT bar 504.39 MT · Miss roll 24.94 MT');
    await expect(panel.locator('.rm-sizes-legend')).toContainText('Miss roll');
    await expect(card.locator('.rm-card-value')).toContainText('1,961.57');
    await expect(card.locator('.rm-card-note')).toHaveText('incl. 102.63 MT miss roll');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await panel.screenshot({ path: `${SHOTS}/rmd-stock-miss-roll-${w}.png` });
  }
  // A size opens its SKUs, the miss roll item among them.
  await panel.locator('.rm-size', { hasText: '8 mm' }).first().click();
  const sku = page.getByRole('dialog', { name: /^8 mm/ });
  await expect(sku.locator('tbody')).toContainText('F01140200007');
  await expect(sku.locator('.pd-stats')).toContainText('Of which miss roll');
  await page.keyboard.press('Escape');
  // The card's drill-down: seven sizes, each with its miss roll.
  await card.click();
  const d = page.getByRole('dialog', { name: 'Finished stock' });
  const table = d.getByRole('table', { name: 'Finished stock by size' });
  await expect(d.locator('.pd-stats')).toContainText('Of which miss roll');
  await expect(table.locator('tbody tr')).toHaveCount(7);
  await expect(table.locator('thead')).toContainText('Of which miss roll (MT)');
  await expect(table.locator('tfoot')).toContainText('1,961.57');
  await expect(table.locator('tfoot')).toContainText('102.63');
  await page.waitForTimeout(600);
  await d.screenshot({ path: `${SHOTS}/rmd-stock-miss-roll-drawer.png` });
  expect(errors).toEqual([]);
});
