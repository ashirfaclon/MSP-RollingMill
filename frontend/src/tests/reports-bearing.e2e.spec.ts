/**
 * RMD Bearing Temperature ready-made report (the user, 12 Dec 2026: "build the bearing temperature report"): the
 * plant's sheet filled from the TMT Mechanical stand forms — the day's last reading, or the picked shift's. Values are
 * read from /api/reports/rmd for a day with real entries, not written here. India time, as the plant.
 */
import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
const SHOTS = 'test-results/screenshots';
const API = 'http://localhost:8521/api/reports/rmd';
test.use({ timezoneId: 'Asia/Kolkata' });

const ist = (s: string) => Date.parse(`${s}+05:30`);
const DATE = '2026-12-12';
const day = { from: ist(`${DATE}T09:00:00`), to: ist(`${DATE}T09:00:00`) + 86_400_000 };
const dayShift = { from: day.from, to: day.from + 12 * 3_600_000 };
const nightShift = { from: day.from + 12 * 3_600_000, to: day.to };
const M = (f: string) => `tmt-mechanical_${f}`;
const values = async (page: Page, requests: unknown[]) =>
  (await (await page.request.post(`${API}/values`, { data: { requests } })).json()).values as Record<string, number | string | null>;
const shown = (v: number | string | null) => (v == null ? '' : String(v));

test('RMD Bearing Temperature: each bearing and oil tank from its form, by day or shift', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 1000 });

  const req = (k: string, form: string, field: string, w: { from: number; to: number }) => ({ k, kind: 'lab', form: M(form), field, agg: 'last', ...w });
  const want = await values(page, [
    req('fly', '20-inch-r-stand', 'flywheel-d-side-c', day),
    req('im5', 'intermill', 'reduction-gear-b5-nd-side-c', day),
    req('old3', 'old-continuous-stand', 'old-c-stand-3-pinion-gear-b2-nd-side-c', day),
    req('size', '20-inch-r-stand', 'size-1-mm', day),
    req('set2', 'intermill', 'pinion-gear-set-2-d-side-c', day),
    req('flyNight', '20-inch-r-stand', 'flywheel-d-side-c', nightShift),
    req('flyDay', '20-inch-r-stand', 'flywheel-d-side-c', dayShift),
  ]);
  expect(typeof want.fly).toBe('number'); // the day has real entries

  await page.goto('/rmd/reports');
  const f = page.frameLocator('iframe.rep-frame');
  await expect(f.locator('#brBoot')).toBeHidden({ timeout: 120_000 });
  await f.locator('#nav button[data-view="library"]').click();
  const card = f.locator('.card', { hasText: 'Bearing Temperature' });
  await expect(card).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/reports-bearing-library.png` });

  const generate = async (shift: string) => {
    await f.locator('#nav button[data-view="library"]').click();
    await card.getByRole('button', { name: /Generate/ }).click();
    await f.locator('#lgDate').fill(DATE);
    await f.locator('#lgFShift').selectOption(shift);
    await f.locator('#lgPrev').click();
    await expect(f.locator('#brBusy')).toBeHidden({ timeout: 60_000 });
  };
  const cell = (r: number, c: number) => f.locator(`#pbody td.xc[data-r="${r}"][data-c="${c}"]`);

  // Day + Night: the day's last reading. 20" R-stand bearing 1 flywheel D side (C7), Intermill bearing 5 reduction
  // gear ND side (F17), Old C/Stand 3 bearing 2 pinion ND side (F25); header date, shift, time, size.
  await generate('');
  await expect(cell(6, 2)).toHaveText(shown(want.fly), { timeout: 30_000 });
  await expect(cell(16, 5)).toHaveText(shown(want.im5));
  await expect(cell(24, 5)).toHaveText(shown(want.old3));
  await expect(cell(12, 7)).toHaveText(shown(want.set2)); // Intermill bearing 1, second pinion gear D side (H13)
  await expect(cell(3, 4)).toHaveText('12-12-2026');
  await expect(cell(3, 1)).toHaveText('Day + Night');
  await expect(cell(3, 7)).toHaveText(/^\d{2}:\d{2}$/);
  await expect(cell(3, 9)).toHaveText(shown(want.size));
  await page.screenshot({ path: `${SHOTS}/reports-bearing-day.png`, fullPage: true });

  // Excel: the readings written into the plant's layout.
  const [dl] = await Promise.all([page.waitForEvent('download'), f.getByRole('button', { name: /Excel \(your format\)/ }).click()]);
  const xml = execFileSync('unzip', ['-p', (await dl.path())!, 'xl/worksheets/sheet1.xml']).toString();
  expect(xml).toMatch(new RegExp(`<c r="C7"[^>]*>(<f>[^<]*</f>)?<v>${want.fly}</v>`));

  // One shift: the Day shift's / Night shift's own last reading.
  await generate('Day');
  await expect(cell(3, 1)).toHaveText(/Day/, { timeout: 30_000 });
  await expect(cell(6, 2)).toHaveText(shown(want.flyDay));
  await generate('Night');
  await expect(cell(3, 1)).toHaveText(/Night/, { timeout: 30_000 });
  await expect(cell(6, 2)).toHaveText(shown(want.flyNight));
  await page.screenshot({ path: `${SHOTS}/reports-bearing-night.png`, fullPage: true });

  expect(errors).toEqual([]);
});
