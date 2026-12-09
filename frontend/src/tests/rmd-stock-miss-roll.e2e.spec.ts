/**
 * RMD Finished stock with the plant's miss roll items (9 Dec 2026, "please add in finished stock"): the seven sized
 * MISS ROLL TMT BAR items as "Miss roll 8 mm" … rows after the bars, in violet, counted in the total; the card says
 * how much of it is miss roll. Real ERP, stock at the end of 8 Dec 2026: bars 1,858.95 + miss roll 102.63 = 1,961.58 MT.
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

test('RMD stock: miss roll rows after the bars, in the total, on the card and in its drill-down — both widths', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const panel = page.locator('section.panel', { hasText: 'Finished stock by size' });
  const card = page.locator('.rm-card', { hasText: 'Finished stock' }).first();
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/rmd/visualization');
    await endOn(page, '2026-12-08');
    await expect(panel.locator('.rm-sizes-total b')).toHaveText('1,961.58 MT', { timeout: 60_000 });
    const names = await panel.locator('.rm-size-name').allInnerTexts();
    // Bars first (largest stock first), then the seven miss roll rows (largest first).
    expect(names.slice(0, 7).every((n) => !/^Miss roll/.test(n))).toBe(true);
    expect(names.slice(7)).toEqual(['Miss roll 10 mm', 'Miss roll 8 mm', 'Miss roll 12 mm', 'Miss roll 16 mm', 'Miss roll 25 mm', 'Miss roll 20 mm', 'Miss roll 32 mm']);
    await expect(panel.locator('.rm-size', { hasText: 'Miss roll 10 mm' }).locator('.rm-tone--subprime')).toHaveCount(1);
    await expect(panel.locator('.rm-sizes-legend')).toContainText('Miss roll');
    await expect(card.locator('.rm-card-value')).toContainText('1,961.58');
    await expect(card.locator('.rm-card-note')).toHaveText('incl. 102.63 MT miss roll');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await panel.screenshot({ path: `${SHOTS}/rmd-stock-miss-roll-${w}.png` });
  }
  // A miss roll row opens its SKU.
  await panel.locator('.rm-size', { hasText: 'Miss roll 8 mm' }).click();
  const sku = page.getByRole('dialog', { name: /Miss roll 8 mm/ });
  await expect(sku.locator('tbody')).toContainText('F01140200007');
  await page.keyboard.press('Escape');
  // The card's drill-down: the total, how much is miss roll, the rows.
  await card.click();
  const d = page.getByRole('dialog', { name: 'Finished stock' });
  await expect(d.locator('.pd-stats')).toContainText('Of which miss roll');
  await expect(d.locator('.pd-stats')).toContainText('102.63');
  await expect(d.getByRole('table', { name: 'Finished stock by size' }).locator('tbody tr')).toHaveCount(14);
  await expect(d.getByRole('table', { name: 'Finished stock by size' }).locator('tfoot')).toContainText('1,961.58');
  await page.waitForTimeout(600);
  await d.screenshot({ path: `${SHOTS}/rmd-stock-miss-roll-drawer.png` });
  expect(errors).toEqual([]);
});
