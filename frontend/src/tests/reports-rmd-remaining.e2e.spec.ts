/**
 * The last RMD ready-made reports (the user, 12 Dec 2026: "start building remaining reports and finish"): Delta-1,
 * Water Filter, Motor Temperature & Current, and Critical Equipment's new Remote L/A, L/R (SEC AMPS dropped). Each is
 * generated for a day with real entries and its cells checked against /api/reports/rmd — values come from the API,
 * not written here. India time, as the plant.
 */
import { test, expect, type FrameLocator, type Page } from '@playwright/test';
const SHOTS = 'test-results/screenshots';
const API = 'http://localhost:8521/api/reports/rmd';
test.use({ timezoneId: 'Asia/Kolkata' });

const ist = (s: string) => Date.parse(`${s}+05:30`);
const dayOf = (d: string) => ({ from: ist(`${d}T09:00:00`), to: ist(`${d}T09:00:00`) + 86_400_000 });
const night = (d: string) => ({ from: ist(`${d}T21:00:00`), to: ist(`${d}T21:00:00`) + 12 * 3_600_000 });
const values = async (page: Page, requests: unknown[]) =>
  (await (await page.request.post(`${API}/values`, { data: { requests } })).json()).values as Record<string, number | string | null>;
const lab = (k: string, form: string, field: string, w: { from: number; to: number }) => ({ k, kind: 'lab', form, field, agg: 'last', ...w });
const shown = (v: number | string | null | undefined) => (v == null ? '' : String(v));

async function generate(f: FrameLocator, name: string, date: string, shift?: string) {
  await f.locator('#nav button[data-view="library"]').click();
  await f.locator('.card', { hasText: name }).first().getByRole('button', { name: /Generate/ }).click();
  await f.locator('#lgDate').fill(date);
  if (shift !== undefined) await f.locator('#lgFShift').selectOption(shift);
  await f.locator('#lgPrev').click();
  await expect(f.locator('#brBusy')).toBeHidden({ timeout: 60_000 });
}

test('RMD remaining reports: Delta-1, Water Filter, Motor Temperature, Critical Equipment remote', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/rmd/reports');
  const f = page.frameLocator('iframe.rep-frame');
  await expect(f.locator('#brBoot')).toBeHidden({ timeout: 120_000 });
  await f.locator('#nav button[data-view="library"]').click();
  for (const n of ['Delta-1 (Cooling Tower Delta-T)', 'Water Filter Daily Report', 'Motor Temperature & Current']) {
    await expect(f.locator('.card', { hasText: n })).toHaveCount(1);
  }
  await page.screenshot({ path: `${SHOTS}/reports-rmd-library-all.png` });
  const cell = (r: number, c: number) => f.locator(`#pbody td.xc[data-r="${r}"][data-c="${c}"]`);

  // Delta-1, 12 Dec: one round (the 3 towers and the power pack, minutes apart) = one row with every form's reading.
  const D = (n: number) => `tmt-mechanical_delta-${n}`;
  const PP = 'tmt-mechanical_power-pack';
  const dRows = (await (await page.request.post(`${API}/rows`, { data: {
    forms: [D(1), D(2), D(3), PP], fields: ['atmosphere-temperature-c', 'hot-water-c', 'cold-water-c', 'body-temperatue-c', 'pressure-bar'],
    ...dayOf('2026-12-12'), date: '2026-12-12' } })).json()).rows as { form: string; v: Record<string, number | string | null> }[];
  const of = (form: string) => dRows.find((r) => r.form === form)!;
  for (const form of [D(1), D(2), D(3), PP]) expect(dRows.filter((r) => r.form === form)).toHaveLength(1);
  await generate(f, 'Delta-1', '2026-12-12');
  await expect(cell(3, 0)).toHaveText('12-12-2026', { timeout: 30_000 });
  await expect(cell(3, 1)).toHaveText(/^\d{2}:\d{2}$/);
  await expect(cell(3, 5)).toHaveText(shown(of(D(1)).v['hot-water-c']));
  await expect(cell(3, 9)).toHaveText(shown(of(D(2)).v['cold-water-c']));
  await expect(cell(3, 11)).toHaveText(shown(of(D(3)).v['hot-water-c']));
  await expect(cell(3, 14)).toHaveText(shown(of(PP).v['body-temperatue-c']));
  await expect(cell(4, 0)).toHaveText(''); // no second round that day
  await page.screenshot({ path: `${SHOTS}/reports-rmd-delta.png` });

  // Water Filter, December: a column per day — day 12 is column O (days 1–15 on top), day 16 starts the lower half.
  const T = (n: number) => `tmt-mechanical_water-filter-tank-${n}`;
  const wf = await values(page, [
    lab('in1', T(1), 'service-in-no-01-kg-cm', dayOf('2026-12-12')),
    lab('rinse2', T(2), 'rinse-no-02-kg-cm', dayOf('2026-12-11')),
    lab('pump', T(1), 'back-wash-water-pump-pressure-kg-cm', dayOf('2026-12-12')),
  ]);
  expect(typeof wf.in1).toBe('number');
  await generate(f, 'Water Filter', '2026-12-12');
  await expect(cell(2, 3)).toHaveText('01-12-2026', { timeout: 30_000 });
  await expect(cell(33, 3)).toHaveText('16-12-2026');
  await expect(cell(1, 1)).toHaveText('DECEMBER-2026');
  await expect(cell(4, 14)).toHaveText(shown(wf.in1));
  await expect(cell(20, 13)).toHaveText(shown(wf.rinse2));
  await expect(cell(23, 14)).toHaveText(shown(wf.pump));
  await page.screenshot({ path: `${SHOTS}/reports-rmd-water-filter.png`, fullPage: true });

  // Motor, 12 Dec Night shift: T Wall 1 body (B6), Mill Water Pump 1 bearing DE (C22), Roughing Stand 1 current (E47)
  // and oil pump body (G47), unit 2 from the 20 R/Stand; no current for the other machines (E6 blank).
  const E = (x: string) => `tmt-electrical-department_${x}`;
  const mo = await values(page, [
    lab('tw1', E('ytable'), 't-wall-1-body-temp', night('2026-12-12')),
    lab('mp1', E('pump-house'), 'mill-water-pump-1-body-bearning-temp-de', night('2026-12-12')),
    lab('cur', E('20-r-stand'), 'roughing-1-current', night('2026-12-12')),
    lab('oil', E('20-r-stand'), 'roughing-1-oil-pump-body', night('2026-12-12')),
    lab('u2', E('20-r-stand'), 'unit-2', night('2026-12-12')),
  ]);
  expect(typeof mo.tw1).toBe('number');
  await generate(f, 'Motor Temperature', '2026-12-12', 'Night');
  await expect(cell(5, 1)).toHaveText(shown(mo.tw1), { timeout: 30_000 });
  await expect(cell(21, 2)).toHaveText(shown(mo.mp1));
  await expect(cell(46, 4)).toHaveText(shown(mo.cur));
  await expect(cell(46, 6)).toHaveText(shown(mo.oil));
  await expect(cell(2, 3)).toHaveText(shown(mo.u2));
  await expect(cell(2, 1)).toHaveText(/Night/);
  await expect(cell(5, 4)).toHaveText('');
  await expect(f.locator('#pbody')).not.toContainText('Remove This field');
  await page.screenshot({ path: `${SHOTS}/reports-rmd-motor.png`, fullPage: true });

  // Critical Equipment: SEC AMPS no longer on the report.
  await generate(f, 'Critical Equipment', '2026-12-12');
  await expect(cell(1, 1)).toHaveText('12-12-2026', { timeout: 30_000 });
  await expect(f.locator('#pbody')).not.toContainText('SEC AMPS');

  expect(errors).toEqual([]);
});
