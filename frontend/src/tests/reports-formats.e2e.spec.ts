/**
 * RMD ready-made formats in the Report Builder (the user, 12 Dec 2026: "build the formats which have no blockers"):
 * Power Consumption VCB, Daily Tensile, Quality Report, Critical Equipment Inspection, Conversion Cost. Each generated
 * for a day with real data and its cells checked against /api/reports/rmd — values are read from the API, not written
 * here. India time, as the plant.
 */
import { test, expect, type FrameLocator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
const SHOTS = 'test-results/screenshots';
const API = 'http://localhost:8521/api/reports/rmd';
test.use({ timezoneId: 'Asia/Kolkata' });

const ist = (s: string) => Date.parse(`${s}+05:30`);
const dayOf = (d: string) => ({ from: ist(`${d}T09:00:00`), to: ist(`${d}T09:00:00`) + 86_400_000 });
const num = (s: string) => Number(s.replace(/,/g, '').replace('%', ''));

async function generate(page: Page, name: string, date: string, opts: { shift?: string; size?: string } = {}): Promise<FrameLocator> {
  const f = page.frameLocator('iframe.rep-frame');
  await f.locator('#nav button[data-view="library"]').click();
  await f.locator('.card', { hasText: name }).first().getByRole('button', { name: /Generate/ }).click();
  await f.locator('#lgDate').fill(date);
  if (opts.shift !== undefined) await f.locator('#lgFShift').selectOption(opts.shift);
  if (opts.size !== undefined) await f.locator('#lgFSize').selectOption(opts.size);
  await f.locator('#lgPrev').click();
  await expect(f.locator('#brBusy')).toBeHidden({ timeout: 60_000 });
  return f;
}
const cell = (f: FrameLocator, r: number, c: number) => f.locator(`#pbody td.xc[data-r="${r}"][data-c="${c}"]`);
const values = async (page: Page, requests: unknown[]) => (await (await page.request.post(`${API}/values`, { data: { requests } })).json()).values as Record<string, number | string | null>;

test('RMD ready-made formats: each fills from its forms / the dashboard as the API answers', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/rmd/reports');
  const f = page.frameLocator('iframe.rep-frame');
  await expect(f.locator('#brBoot')).toBeHidden({ timeout: 120_000 });
  for (const n of ['Power Consumption VCB-1, 2, 3 TMT', 'Daily Tensile Report', 'Quality Report RMD', 'Critical Equipment Inspection', 'Conversion Cost Sheet']) {
    await expect(f.locator('.card', { hasText: n })).toHaveCount(1);
  }
  await page.screenshot({ path: `${SHOTS}/reports-formats-library.png` });

  // Power: the month of 11 Dec, a row per day — 7 Dec: VCB-1's first previous and last present reading, actual = present − previous.
  await generate(page, 'Power Consumption VCB', '2026-12-11');
  const d7 = dayOf('2026-12-07');
  const vcb = await values(page, [
    { k: 'prev', kind: 'lab', form: 'tmt-electrical-department_power-reading-vcb-1', field: 'previous-kwh-vcb-1', agg: 'first', ...d7 },
    { k: 'pres', kind: 'lab', form: 'tmt-electrical-department_power-reading-vcb-1', field: 'present-kwh-vcb-1', agg: 'last', ...d7 },
  ]);
  await expect(cell(f, 10, 0)).toHaveText('07-12-2026');
  await expect.poll(async () => num(await cell(f, 10, 2).innerText()), { timeout: 30_000 }).toBeCloseTo(vcb.pres as number, 1);
  expect(num(await cell(f, 10, 3).innerText())).toBeCloseTo((vcb.pres as number) - (vcb.prev as number), 0);
  await expect(f.locator('#pbody')).toContainText('FOR THE MONTH OF DECEMBER-2026');
  await page.screenshot({ path: `${SHOTS}/reports-format-vcb.png` });

  // Tensile: 7 Dec, Day shift — the samples the lab marked Day, a row each; sectional weight by the sheet's formula.
  const rows = async (shift: string | null, size: string | null) => (await (await page.request.post(`${API}/rows`, { data: {
    forms: ['tmt-qc-lab_new-stand-side', 'tmt-qc-lab_old-stand-side'], fields: ['size-mm', 'weight-g', 'length-mm', 'yield-strength-n-mm'],
    ...dayOf('2026-12-07'), date: '2026-12-07', shift, size, sizeField: 'size-mm' } })).json()).rows as { v: Record<string, number | string> }[];
  const dayRows = await rows('Day', null);
  expect(dayRows.length).toBeGreaterThan(0);
  await generate(page, 'Daily Tensile Report', '2026-12-07', { shift: 'Day', size: '' });
  await expect(cell(f, 6, 1)).toHaveText(String(dayRows[0].v['size-mm']), { timeout: 30_000 });
  await expect(cell(f, 6 + dayRows.length - 1, 0)).toHaveText(String(dayRows.length));
  await expect(cell(f, 6 + dayRows.length, 0)).toHaveText('');
  expect(num(await cell(f, 6, 4).innerText())).toBeCloseTo((dayRows[0].v['weight-g'] as number) / (dayRows[0].v['length-mm'] as number), 2);
  await expect(cell(f, 3, 17)).toHaveText('Shift:- Day shift');
  // Excel: the samples written into the format.
  const [dl] = await Promise.all([page.waitForEvent('download'), f.getByRole('button', { name: /Excel \(your format\)/ }).click()]);
  const xml = execFileSync('unzip', ['-p', (await dl.path())!, 'xl/worksheets/sheet1.xml']).toString();
  expect(xml).toContain(`<t>${dayRows[0].v['size-mm']}</t>`);
  await page.screenshot({ path: `${SHOTS}/reports-format-tensile.png` });

  // Quality: 7 Dec, 16 mm, both shifts — a row per sample with its date of testing and yield strength.
  const q = await rows(null, '16');
  await generate(page, 'Quality Report RMD', '2026-12-07', { shift: '', size: '16' });
  await expect(cell(f, 6, 1)).toHaveText('07-12-2026', { timeout: 30_000 });
  expect(num(await cell(f, 6, 3).innerText())).toBeCloseTo(q[0].v['yield-strength-n-mm'] as number, 1);
  await expect(cell(f, 6 + Math.min(q.length, 50) - 1, 0)).toHaveText(String(Math.min(q.length, 50)));
  await expect(cell(f, 4, 0)).toHaveText('Size:- 16 mm');
  await page.screenshot({ path: `${SHOTS}/reports-format-quality.png` });

  // Critical equipment: 12 Dec — the day's last status of each item, and the shift it was filed in.
  const ce = await values(page, [
    { k: 'slip', kind: 'lab', form: 'tmt-electrical-department_2000hp-slp-motor-and-lrs-1', field: '2000hp-slp-motor-lrs-1-slip-ring', agg: 'last', ...dayOf('2026-12-12') },
    { k: 'shift', kind: 'lab', form: 'tmt-electrical-department_2000hp-slp-motor-and-lrs-1', field: 'shift', agg: 'last', ...dayOf('2026-12-12') },
  ]);
  await generate(page, 'Critical Equipment', '2026-12-12');
  await expect(cell(f, 5, 1)).toHaveText(String(ce.slip), { timeout: 30_000 });
  await expect(cell(f, 1, 5)).toHaveText(String(ce.shift));
  await expect(cell(f, 1, 1)).toHaveText('12-12-2026');
  await page.screenshot({ path: `${SHOTS}/reports-format-critical.png` });

  // Conversion cost: November — the dashboard's costing table, month to date on 30 Nov.
  const nov = { from: ist('2026-11-01T09:00:00'), to: ist('2026-12-01T09:00:00') };
  const cost = await values(page, [
    { k: 'conv', kind: 'tag', id: 'kpi.RMD.costing.all.online_conversionPerMt', agg: 'avg', ...nov },
    { k: 'pct', kind: 'tag', id: 'kpi.RMD.costing.all.online_missRoll_pct', agg: 'avg', ...nov },
    { k: 'billet', kind: 'tag', id: 'kpi.RMD.costing.all.all_billetMt', agg: 'avg', ...nov },
  ]);
  await generate(page, 'Conversion Cost', '2026-11-30');
  await expect(f.locator('#pbody')).toContainText("CONVERSION COST - Nov'26", { timeout: 30_000 });
  await expect.poll(async () => num(await cell(f, 23, 4).innerText()), { timeout: 30_000 }).toBeCloseTo(cost.conv as number, 1);
  expect(num(await cell(f, 7, 3).innerText())).toBeCloseTo(cost.pct as number, 1);
  expect(num(await cell(f, 4, 8).innerText())).toBeCloseTo(cost.billet as number, 1);
  await page.screenshot({ path: `${SHOTS}/reports-format-cost.png` });

  expect(errors).toEqual([]);
});
