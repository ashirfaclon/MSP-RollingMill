/**
 * HSM Asset Health's hydraulic power pack and pump house cards (the user, 7 Dec 2026), from HSM Mechanical's Media
 * System and Pump House daily checklists: a second row of four cards; lowest oil level, highest oil temp, lowest
 * pressure over the drive group's packs, pump house sum of the mill pumps (whole mill); each opens its drill-down.
 * The forms hold only test entries (7 Dec 2026, left out), so the filled case is answered here in the report's shape —
 * never on the dashboard.
 */
import { test, expect, type Page } from '@playwright/test';
const S = 'test-results/screenshots';

const PACKS = [['Roughing HP', 'roughing'], ['Roughing LP', 'roughing'], ['Vertical Edger', 'roughing'],
  ['Finishing LP', 'finishing'], ['Finishing HP 1', 'finishing'], ['Finishing HP 2', 'finishing']] as const;
const packs = (lv: number[], t: number[], p: number[]) =>
  PACKS.map(([pack, group], i) => ({ pack, group, levelPct: lv[i], tempC: t[i], pressureBar: p[i], remark: i === 4 ? 'Topped up' : null }));
const pumpEntry = (date: string, bars: Record<number, number | null>) => {
  const pumps = [1, 2, 3, 8, 9, 10, 4, 5, 6, 7, 11, 12].map((n) => ({ pump: n, toMill: [1, 2, 3, 8, 9, 10].includes(n), bar: bars[n] ?? null }));
  const mill = pumps.filter((x) => x.toMill && x.bar !== null);
  return { date, checkedBy: 'R. Sahu', remarks: null, pumps, millSumBar: mill.reduce((a, x) => a + x.bar!, 0), millFilled: mill.length };
};
const report = () => {
  const day1 = { date: '2026-12-06', checkedBy: 'R. Sahu', packs: packs([80, 78, 82, 75, 70, 77], [42, 44, 41, 47, 49, 46], [120, 40, 110, 35, 160, 158]) };
  const day2 = { date: '2026-12-07', checkedBy: 'R. Sahu', packs: packs([79, 64, 81, 74, 68, 76], [43, 45, 41, 48, 51, 47], [121, 38, 112, 36, 155, 159]) };
  const p1 = pumpEntry('2026-12-06', { 1: 3.2, 2: 3.1, 3: 3, 8: 2.9, 9: 3.3, 10: 3.1, 4: 2, 5: 2.1 });
  const p2 = pumpEntry('2026-12-07', { 1: 3.2, 2: 3, 3: 3.1, 8: 2.8, 9: null, 10: 3, 4: 2, 11: 1.9 });
  return {
    from: '2026-12-06', to: '2026-12-07', forms: { media: 'm', pumps: 'p' }, logbook: { connection: 'up', message: 'ok' },
    latestPacks: day2.packs.map((x) => ({ ...x, date: '2026-12-07' })), mediaEntries: [day1, day2],
    latestPumps: p2, pumpEntries: [p1, p2], lastDate: '2026-12-07', lastPumpDate: '2026-12-07',
  };
};
const row = (page: Page) => page.getByRole('region', { name: 'Hydraulic power packs and pump house' });
const card = (page: Page, name: string) => row(page).locator('.rm-card', { hasText: name });
const group = async (page: Page, name: string) => {
  await page.locator('.topbar').getByRole('button', { name: /^Drive group: / }).click();
  await page.getByRole('listbox', { name: 'Drive group' }).getByRole('option', { name }).click();
};

test('real forms (only test entries so far): four cards in one row, no entries, both widths, a day and a year', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/hsm/asset-health');
    for (const preset of ['Today', 'Current Year']) {
      await page.getByRole('button', { name: /Duration/ }).click();
      await page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: preset, exact: true }).click();
      const apply = page.getByRole('dialog', { name: 'Select period' }).getByRole('button', { name: 'Apply' });
      if (await apply.isVisible().catch(() => false)) await apply.click();
      await expect(row(page).locator('.rm-card-label:not([aria-hidden="true"] *)'))
        .toHaveText([/^Lowest tank oil level/, /^Highest pack oil temp/, /^Lowest system pressure/, /^Pump house 0–4 bar sum/]);
      for (const name of ['Lowest tank oil level', 'Pump house']) await expect(card(page, name)).toContainText('No entries recorded yet', { timeout: 60_000 });
      const tops = await row(page).locator('.rm-card').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(tops).size, `${w} ${preset} one row`).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${S}/hsm-hydraulics-real-${w}-${preset.replace(' ', '')}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('filled (mocked in the report\'s shape): figures, where, groups, drill-downs', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/hsm/hydraulics?**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(report()) }));
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/hsm/asset-health');
  // Finishing (the default): Finishing LP / HP 1 / HP 2.
  await expect(card(page, 'Lowest tank oil level').locator('.rm-card-value')).toHaveText(/^68\s*%$/);
  await expect(card(page, 'Lowest tank oil level')).toContainText('Finishing HP 1');
  await expect(card(page, 'Highest pack oil temp').locator('.rm-card-value')).toHaveText(/^51\s*°C$/);
  await expect(card(page, 'Lowest system pressure').locator('.rm-card-value')).toHaveText(/^36\s*bar$/);
  await expect(card(page, 'Lowest system pressure')).toContainText('Finishing LP');
  // Pump house: 3.2 + 3 + 3.1 + 2.8 + 3 (pump 9 blank) = 15.1, cooling tower not added.
  await expect(card(page, 'Pump house').locator('.rm-card-value')).toHaveText(/^15\.1\s*bar$/);
  await expect(card(page, 'Pump house')).toContainText('5 of 6 mill pumps');
  await page.screenshot({ path: `${S}/hsm-hydraulics-mock-finishing.png`, fullPage: true });

  await group(page, 'Roughing');
  await expect(card(page, 'Lowest tank oil level').locator('.rm-card-value')).toHaveText(/^64\s*%$/);
  await expect(card(page, 'Lowest tank oil level')).toContainText('Roughing LP');
  await expect(card(page, 'Pump house').locator('.rm-card-value')).toHaveText(/^15\.1\s*bar$/);
  await group(page, 'Auxiliary');
  await expect(card(page, 'Lowest tank oil level')).toContainText('No power pack in this group');
  await expect(card(page, 'Pump house').locator('.rm-card-value')).toHaveText(/^15\.1\s*bar$/);
  await group(page, 'All');
  await expect(card(page, 'Highest pack oil temp').locator('.rm-card-value')).toHaveText(/^51\s*°C$/);

  await card(page, 'Lowest tank oil level').click();
  const media = page.getByRole('dialog');
  await expect(media.getByRole('table', { name: 'Each power pack at its latest reading' }).locator('tbody tr')).toHaveCount(6);
  await expect(media).toContainText('Topped up');
  await expect(media.getByRole('table', { name: 'Every checklist of the period' }).locator('tbody tr')).toHaveCount(2);
  await page.waitForTimeout(700); // the drawer slides in
  await page.screenshot({ path: `${S}/hsm-hydraulics-mock-media-drawer.png` });
  await page.keyboard.press('Escape');

  await card(page, 'Pump house').click();
  const pumps = page.getByRole('dialog');
  await expect(pumps.getByRole('table', { name: 'Each pump at the latest checklist' }).locator('tbody tr')).toHaveCount(12);
  await expect(pumps).toContainText('Cooling tower · record only');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${S}/hsm-hydraulics-mock-pump-drawer.png` });
});
