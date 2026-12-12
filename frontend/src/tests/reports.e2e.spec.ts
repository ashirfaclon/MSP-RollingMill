/**
 * Report Builder (docs/REPORT_BUILDER_PLAN.md; the user, 12 Dec 2026): the copied Pellet builder inside the Reports page,
 * on our backend. A made-up format (fixtures/report-format-test.xlsx — not a plant sheet) is imported keeping its exact
 * layout, four cells are linked to an ERP field, a dashboard KPI, a form number and a form text, and the report for
 * 7 Dec 2026 is checked against /api/reports/rmd/values, the downloaded Excel included. Real data, so values are read
 * from the API rather than written here. India time, as the plant.
 */
import { test, expect, type FrameLocator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
const SHOTS = 'test-results/screenshots';
const API = 'http://localhost:8521/api/reports';
test.use({ timezoneId: 'Asia/Kolkata' });

const ist = (s: string) => Date.parse(`${s}+05:30`);
const DAY = { from: ist('2026-12-07T09:00:00'), to: ist('2026-12-08T09:00:00') };

async function open(page: Page, mill: string): Promise<FrameLocator> {
  await page.goto(`/${mill}/reports`);
  const f = page.frameLocator('iframe.rep-frame');
  await expect(f.locator('#nav')).toBeAttached({ timeout: 60_000 });
  await expect(f.locator('#brBoot')).toBeHidden({ timeout: 120_000 });
  return f;
}
const link = async (f: FrameLocator, r: number, c: number, q: string, id: string) => {
  await f.locator(`#wrap td.xc[data-r="${r}"][data-c="${c}"]`).click();
  await f.locator('#fq').fill(q);
  await f.locator(`.tl[data-id="${id}"]`).first().click();
};
const num = (s: string) => Number(s.replace(/,/g, ''));

test('Reports: import a format, link cells, generate a day — values as the backend, Excel too', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  // The page at both widths: the builder fills the main area, nothing overflows; no date / rolling pickers here.
  for (const w of [1366, 1920]) {
    await page.setViewportSize({ width: w, height: 1000 });
    const f = await open(page, 'rmd');
    await expect(f.locator('#libPage h2')).toHaveText('Reports · RMD');
    await expect(page.getByRole('button', { name: /Duration/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/reports-library-${w}.png` });
  }
  // The sidebar does not list Reports yet (plan §8: the menu item comes at the end).
  await expect(page.getByRole('link', { name: /Reports/ })).toHaveCount(0);

  const f = page.frameLocator('iframe.rep-frame');
  await f.locator('#fileIn').setInputFiles('src/tests/fixtures/report-format-test.xlsx');
  await f.getByText('Keep my exact Excel layout').click();
  await expect(f.locator('#wrap td.xc[data-r="0"][data-c="0"]')).toContainText('RMD DAILY CHECK');
  // The mill's sources: forms, Influx, ERP and dashboard KPIs.
  await expect(f.locator('#flist')).toContainText('Logbook (forms)');
  await expect(f.locator('#flist')).toContainText('Influx (plant historian)');
  await expect(f.locator('#flist')).toContainText('ERP log sheet');
  await expect(f.locator('#flist')).toContainText('Dashboard KPIs');

  await link(f, 3, 2, 'INPUT_MT', 'erp.RMD.all.INPUT_MT');
  await link(f, 4, 2, 'Mass yield', 'kpi.RMD.production.all.massYieldPct');
  await link(f, 5, 2, 'actual kwh vcb 1', 'tmt-electrical-department_power-reading-vcb-1.actual-kwh-vcb-1');
  await link(f, 6, 2, 'grade', 'tmt-qc-lab_new-stand-side.grade');
  await page.screenshot({ path: `${SHOTS}/reports-linked.png` });

  await f.getByText('change date').click();
  await f.locator('#gDate').fill('2026-12-07');
  await f.locator('#gGo').click();

  const api = await (await page.request.post(`${API}/rmd/values`, { data: { requests: [
    { k: 'input', kind: 'tag', id: 'erp.RMD.all.INPUT_MT', agg: 'sum', ...DAY },
    { k: 'yield', kind: 'tag', id: 'kpi.RMD.production.all.massYieldPct', agg: 'avg', ...DAY },
    { k: 'vcb', kind: 'lab', form: 'tmt-electrical-department_power-reading-vcb-1', field: 'actual-kwh-vcb-1', agg: 'avg', ...DAY },
    { k: 'grade', kind: 'lab', form: 'tmt-qc-lab_new-stand-side', field: 'grade', agg: 'avg', ...DAY },
  ] } })).json();
  const v = api.values as Record<string, number | string | null>;
  expect(typeof v.input).toBe('number');
  const cell = (r: number) => f.locator(`#pbody td.xc[data-r="${r}"][data-c="2"]`);
  await expect(f.locator('#pbody')).toContainText('Date :- 07-12-2026', { timeout: 60_000 });
  await expect.poll(async () => num(await cell(3).innerText()), { timeout: 60_000 }).toBeCloseTo(v.input as number, 2);
  expect(num(await cell(4).innerText())).toBeCloseTo(v.yield as number, 2);
  expect(num(await cell(5).innerText())).toBeCloseTo(v.vcb as number, 0);
  // A text field: the day's last entry, though the cell asks for the builder's default (Average).
  expect(typeof v.grade).toBe('string');
  await expect(cell(6)).toHaveText(String(v.grade));
  // The sheet's own formula over a linked cell: =C4*2.
  expect(num(await cell(8).innerText())).toBeCloseTo((v.input as number) * 2, 1);
  await page.screenshot({ path: `${SHOTS}/reports-generated.png` });

  // Excel: written into the original file, the value in C4.
  const [dl] = await Promise.all([page.waitForEvent('download'), f.getByRole('button', { name: /Excel \(your format\)/ }).click()]);
  const file = await dl.path();
  const xml = execFileSync('unzip', ['-p', file!, 'xl/worksheets/sheet1.xml']).toString();
  expect(xml).toMatch(new RegExp(`r="C4"[^>]*>(<f>[^<]*</f>)?<v>${String(Math.round((v.input as number) * 100) / 100).replace('.', '\\.')}`));

  // Save: on the server, in this mill's library.
  await f.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(f.locator('#toast')).toContainText('Template saved · v1');
  const saved = (await (await page.request.get(`${API}/rmd/templates`)).json()).templates as { id: string; name: string }[];
  const mine = saved.filter((t) => t.name === 'report-format-test');
  expect(mine.length).toBeGreaterThan(0);

  // Another mill's library does not show it.
  const hsm = await open(page, 'hsm');
  await expect(hsm.locator('#libPage h2')).toHaveText('Reports · HSM');
  await expect(hsm.locator('#libPage')).not.toContainText('report-format-test');

  // CSV: a cell that starts like a formula is written as text; numbers are left alone.
  const frame = page.frames().find((x) => x.url().includes('/report-builder/'))!;
  expect(await frame.evaluate(() => [(window as unknown as { brCsvCell: (v: unknown) => string }).brCsvCell('=1+1'), (window as unknown as { brCsvCell: (v: unknown) => string }).brCsvCell('@cmd'), (window as unknown as { brCsvCell: (v: unknown) => string }).brCsvCell('-12.5')]))
    .toEqual(["'=1+1", "'@cmd", '-12.5']);

  // Leave nothing behind.
  for (const t of mine) await page.request.delete(`${API}/rmd/templates/${t.id}`);
  expect(errors).toEqual([]);
});
