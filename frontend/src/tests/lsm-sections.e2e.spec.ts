/**
 * LSM · Sections rolled (the user, 14 Dec 2026): the last section entered and every run of the period with its date,
 * shift and billet, from the LSM Production Sheet — checked against /api/lsm/sections (real data, so the values come
 * from the API, not written here). Today (often nothing entered yet → the last entry before it), 1–14 Dec and Current
 * Year, at 1366 and 1920; nothing overflows. India time, as the plant.
 */
import { test, expect, type Page } from '@playwright/test';
const SHOTS = 'test-results/screenshots';
const API = 'http://localhost:8521/api/lsm/sections';
test.use({ timezoneId: 'Asia/Kolkata' });

type Run = { date: string; shift: 'Day' | 'Night' | null; section: string; billet: string | null };
type Report = { from: string; to: string; last: Run | null; runs: Run[] };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;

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

test('LSM Sections rolled: the last entered and the period\'s runs, as the API, every period, both widths', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const panel = page.locator('section.panel', { hasText: 'Sections rolled' });
  const last = panel.getByLabel('Last section entered');
  const table = panel.getByRole('table', { name: 'Sections rolled in the period' });

  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    await page.goto('/lsm/visualization');

    // Today: the sheet is filled after the run, so the period is usually empty and the last entry is from before it.
    await preset(page, 'Today');
    const seen = await page.waitForResponse((r) => r.url().includes('/api/lsm/sections') && r.ok(), { timeout: 60_000 }).catch(() => null);
    const today = (seen ? await seen.json() : null) as Report | null;
    const t = today ?? ((await (await page.request.get(`${API}?from=2026-12-14&to=2026-12-14`)).json()) as Report);
    if (t.last) {
      await expect(last).toContainText(t.last.section, { timeout: 60_000 });
      await expect(last).toContainText(t.last.shift ? `${t.last.shift} shift` : 'Shift not given');
      if (t.last.date < t.from) await expect(last).toContainText(`Last entry · ${dm(t.last.date)}`);
    }
    if (!t.runs.length) await expect(panel).toContainText('No section entered for');
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/lsm-sections-today-${w}.png` });

    // 1–14 Dec: every run, newest first, as the API.
    await range(page, '2026-12-01', '2026-12-14');
    const dec = (await (await page.request.get(`${API}?from=2026-12-01&to=2026-12-14`)).json()) as Report;
    expect(dec.runs.length).toBeGreaterThan(0);
    await expect(table.locator('tbody tr')).toHaveCount(dec.runs.length, { timeout: 60_000 });
    const first = dec.runs[0];
    await expect(table.locator('tbody tr').first()).toHaveText([dm(first.date), first.shift ?? '—', first.section, first.billet ?? '—'].join(''));
    await expect(last).toContainText(dec.last!.section);
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/lsm-sections-dec-${w}.png` });

    // The drill-down: the period's runs with the Data source and Formula boxes, as every other panel.
    await last.click();
    const drawer = page.getByRole('dialog', { name: 'Sections rolled' });
    await expect(drawer.getByRole('table', { name: 'Sections rolled, every run of the period' }).locator('tbody tr')).toHaveCount(dec.runs.length);
    const source = drawer.getByRole('region', { name: 'Data source' });
    await expect(source).toContainText('Light Structure Mill → LSM Production Sheet → PRODUCTION SHEET');
    await expect(source).toContainText('Section, Billet Size, Date, Shift');
    await expect(drawer.getByRole('region', { name: 'Formula' })).toContainText('Run = back-to-back entries of one date and shift with the same section and billet');
    await source.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/lsm-sections-drawer-${w}.png` });
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();

    // Current Year: the whole list, scrolling inside the panel.
    await preset(page, 'Current Year');
    const yr = (await (await page.request.get(`${API}?from=2026-01-01&to=2026-12-14`)).json()) as Report;
    await expect(table.locator('tbody tr')).toHaveCount(yr.runs.length, { timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await panel.boundingBox();
    expect(box!.height).toBeLessThan(420);
    await page.screenshot({ path: `${SHOTS}/lsm-sections-year-${w}.png` });
  }
  expect(errors).toEqual([]);
});
