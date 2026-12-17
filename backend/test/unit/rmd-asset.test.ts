/** RMD asset health: the bearing and oil-tank form fields, read as equipment · point. */
import { describe, expect, test } from 'vitest';
import { bearingGroup, bearingOf, lastDates, notRunningField, oilGroup, standsRun, tankLitres, withLimits, type RmdFormEntry } from '../../src/modules/rmd/asset.service';

describe('RMD bearing fields', () => {
  test.each([
    ['20-inch-r-stand', 'flywheel-d-side-c', '20" R stand', 'Flywheel D side'],
    ['intermill', 'pinion-gear-nd-side-c', 'Intermill', 'Pinion gear ND side'],
    ['old-continuous-stand', 'old-c-stand-3-reduction-gear-d-side-c', 'OC stand 3', 'Reduction gear D side'],
    ['new-continuous-stand', 'new-c-stand-8-pinion-gear-nd-side-c', 'NC stand 8', 'Pinion gear ND side'],
    // Several bearings per gearbox, and the intermill's second pinion set (the plant's sheet, 25 Nov 2026).
    ['20-inch-r-stand', 'reduction-gear-b3-nd-side-c', '20" R stand', 'Reduction gear B3 ND side'],
    ['intermill', 'reduction-gear-b5-d-side-c', 'Intermill', 'Reduction gear B5 D side'],
    ['intermill', 'pinion-gear-set-2-d-side-c', 'Intermill', 'Pinion gear set 2 D side'],
    ['intermill', 'pinion-gear-set-2-b3-nd-side-c', 'Intermill', 'Pinion gear set 2 B3 ND side'],
    ['old-continuous-stand', 'old-c-stand-1-pinion-gear-b2-d-side-c', 'OC stand 1', 'Pinion gear B2 D side'],
    ['new-continuous-stand', 'new-c-stand-8-reduction-gear-b2-nd-side-c', 'NC stand 8', 'Reduction gear B2 ND side'],
  ])('%s · %s → %s · %s', (form, field, equipment, point) => expect(bearingOf(form, field)).toEqual({ equipment, point }));
  test('not a bearing field', () => {
    expect(bearingOf('intermill', 'size-1-mm')).toBeNull();
    expect(bearingOf('oil-tank-level', '20-r-stand')).toBeNull();
  });
});

const e = (form: string, time: string, res: Record<string, unknown>, date = time.slice(0, 10)): RmdFormEntry => ({ form, date, time, createdMs: 0, res });

describe('RMD bearing and oil groups', () => {
  const entries = [
    e('20-inch-r-stand', '2026-10-15T08:00:00', { 'flywheel-d-side-c': 50, 'pinion-gear-d-side-c': 61 }),
    e('20-inch-r-stand', '2026-10-15T20:00:00', { 'flywheel-d-side-c': 55, 'pinion-gear-d-side-c': 58 }),
    e('16-inch-r-stand', '2026-10-15T09:00:00', { 'reduction-gear-nd-side-c': 63 }),
    e('intermill', '2026-10-15T09:00:00', { 'flywheel-d-side-c': 90 }),
    e('oil-tank-level', '2026-10-15', { '20-r-stand': 14, '16-r-stand': 11.5, intermill: 9 }),
    e('oil-tank-temperature', '2026-10-15', { '20-r-stand-c': 41, '16-r-stand-c': 43 }),
  ];
  test('roughing: each form\'s latest entry; the hottest of them; the trend of each entry\'s hottest', () => {
    const g = bearingGroup(entries, 'roughing');
    expect(g.max).toMatchObject({ equipment: '16" R stand', point: 'Reduction gear ND side', value: 63 });
    expect(g.latest.map((r) => r.value)).toEqual([63, 55, 58]);   // 16" first; 20" from its 20:00 entry
    expect(g.trend.map((t) => t.maxC)).toEqual([61, 63, 58]);
    // History: every bearing of every entry, oldest first (the user, 31 Oct 2026).
    expect(g.history.map((h) => `${h.time?.slice(11, 16)} ${h.equipment} ${h.point} ${h.value}`)).toEqual([
      '08:00 20" R stand Flywheel D side 50', '08:00 20" R stand Pinion gear D side 61',
      '09:00 16" R stand Reduction gear ND side 63',
      '20:00 20" R stand Flywheel D side 55', '20:00 20" R stand Pinion gear D side 58',
    ]);
  });
  test('oil: roughing tanks only; each level in litres; the lowest against its capacity', () => {
    const o = oilGroup(entries, 'roughing');
    expect(o.level.map((r) => [r.equipment, r.value])).toEqual([['20" R stand', 14], ['16" R stand', 11.5]]);
    // 14 in × 0.0254 × 1.63 × 1.26 m = 0.730 m³ = 730 L of 2,670 L.
    expect(o.level[0]).toMatchObject({ litres: 730, capacityL: 2670 });
    expect(o.minLevel).toMatchObject({ equipment: '16" R stand', value: 11.5, litres: 600 });
    expect(o.temperature.map((r) => r.value)).toEqual([41, 43]);
  });

  test('tank sizes give the plant\'s capacities; a full tank (its depth in inches) is its capacity', () => {
    expect(tankLitres('20-r-stand', 1.3 / 0.0254)).toEqual({ litres: 2670, capacityL: 2670 });
    expect(tankLitres('intermill', 1.01 / 0.0254)).toEqual({ litres: 1275, capacityL: 1275 });
    expect(tankLitres('new-continuous-stand-7-8', 1)).toEqual({ litres: 27, capacityL: 932 });   // 27.2 L an inch
  });

  test('limits: bearings 45–65 °C, flywheel 45–80 °C, oil tank temperature 45–65 °C; level a minimum % of capacity', () => {
    const g = bearingGroup(entries, 'route');   // intermill flywheel D side 90 °C: outside, not a full band width (35) past
    expect(g.latest[0]).toMatchObject({ point: 'Flywheel D side', value: 90, min: 45, max: 80, status: 'high', severity: 'warning' });
    const r = bearingGroup(entries, 'roughing').latest;
    expect(r.find((x) => x.point === 'Reduction gear ND side')).toMatchObject({ value: 63, max: 65, status: 'ok' });
    const o = oilGroup(entries, 'roughing');
    expect(o.temperature.map((x) => x.status)).toEqual(['low', 'low']);   // 41, 43 °C < 45
    expect(o.level[0]).toMatchObject({ min: 25, max: null });
    const band = { min: 45, max: 80, critical: { below: 10, above: 115 } };
    expect(withLimits({ equipment: 'x', point: 'Flywheel ND side', value: 79, at: '' }, band)).toMatchObject({ status: 'ok', severity: null });
    expect(withLimits({ equipment: 'x', point: 'Flywheel ND side', value: 120, at: '' }, band)).toMatchObject({ status: 'high', severity: 'critical' });
    // The level is judged as a share of the tank's capacity, not in inches.
    expect(withLimits({ equipment: 'x', point: 'Level', value: 5, at: '' }, { min: 25, max: null, critical: { below: 21.25, above: null } }, 30).status).toBe('ok');
  });

  test('the Date places an entry; Time (when filled) only orders two entries of one Date', () => {
    const late = [
      e('intermill', '2026-10-15T17:00:00', { 'flywheel-d-side-c': 70 }, '2026-10-14'),   // filled late for 14 Oct
      e('intermill', '2026-10-14T20:00:00', { 'flywheel-d-side-c': 60 }, '2026-10-13'),
    ];
    const g = bearingGroup(late, 'route');
    expect(g.latest[0]).toMatchObject({ value: 70, at: '2026-10-14' });
    expect(g.trend.map((t) => t.at)).toEqual(['2026-10-13', '2026-10-14']);
  });
});

describe('RMD last recorded entry', () => {
  test('per group and card, the latest Date up to the period end with a reading', () => {
    const rows = [
      e('20-inch-r-stand', '2026-10-20T08:00:00', { 'flywheel-d-side-c': 50 }),
      e('20-inch-r-stand', '2026-10-25T08:00:00', { 'flywheel-d-side-c': '' }),        // nothing filled
      e('intermill', '2026-10-31T08:00:00', { 'flywheel-d-side-c': 60 }),              // after the period
      e('oil-tank-level', '2026-10-15', { intermill: 9 }),                              // a route tank only
      e('oil-tank-temperature', '2026-10-22', { '20-r-stand-c': 41 }),
    ];
    expect(lastDates(rows, '2026-10-29')).toEqual({
      roughing: { bearing: '2026-10-20', level: null, temperature: '2026-10-22' },
      route: { bearing: null, level: '2026-10-15', temperature: null },
    });
  });
});

describe('RMD continuous stands by rolling size (the plant\'s sheet, 17 Dec 2026)', () => {
  // Every OC stand's reduction gear D side; stands 5 and 6 typed as 0.
  const oc = (size1: string, size2 = '12 MM') => ({
    'size-1-mm': size1, 'size-2-mm': size2,
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`old-c-stand-${n}-reduction-gear-d-side-c`, n <= 4 ? 50 + n : 0])),
  });
  test('the size table: Old reads Size 1, New reads Size 2; a size not listed counts every stand', () => {
    expect(standsRun('old-continuous-stand', { 'size-1-mm': '10 MM', 'size-2-mm': '12 MM' })).toEqual({ sizeMm: 10, running: 4, stands: 6 });
    expect(standsRun('old-continuous-stand', { 'size-1-mm': '8 MM' })).toEqual({ sizeMm: 8, running: 6, stands: 6 });
    expect(standsRun('old-continuous-stand', { 'size-1-mm': '12 MM' })?.running).toBe(2);
    expect(standsRun('new-continuous-stand', { 'size-1-mm': '20 MM', 'size-2-mm': '16 MM' })).toEqual({ sizeMm: 16, running: 4, stands: 8 });
    expect(standsRun('new-continuous-stand', { 'size-2-mm': '10 MM' })?.running).toBe(8);
    expect(standsRun('old-continuous-stand', { 'size-1-mm': '20 MM' })).toBeNull();   // not an Old line size
    expect(standsRun('old-continuous-stand', {})).toBeNull();
    expect(standsRun('intermill', { 'size-1-mm': '10 MM' })).toBeNull();
    expect(notRunningField('old-continuous-stand', 'old-c-stand-5-pinion-gear-b2-nd-side-c', { 'size-1-mm': '10 MM' })).toBe(true);
    expect(notRunningField('old-continuous-stand', 'old-c-stand-4-pinion-gear-nd-side-c', { 'size-1-mm': '10 MM' })).toBe(false);
  });
  test('10 mm on the Old line: OC 5 and 6 are NA — not in the readings, the hottest, the trend or the history', () => {
    const g = bearingGroup([e('old-continuous-stand', '2026-12-12T11:05:00', oc('10 MM'))], 'route');
    expect(g.latest.map((r) => r.equipment)).toEqual(['OC stand 1', 'OC stand 2', 'OC stand 3', 'OC stand 4']);
    expect(g.latest.some((r) => r.status === 'low')).toBe(false);
    expect(g.notRunning).toEqual([{ equipment: 'OC stand 5', sizeMm: 10, at: '2026-12-12' }, { equipment: 'OC stand 6', sizeMm: 10, at: '2026-12-12' }]);
    expect(g.history.every((h) => !/OC stand [56]/.test(h.equipment))).toBe(true);
    expect(g.max?.value).toBe(54);
  });
  test('8 mm runs every Old stand; a size not in the table shows every stand as before', () => {
    expect(bearingGroup([e('old-continuous-stand', '2026-12-12T11:05:00', oc('8 MM'))], 'route').latest).toHaveLength(6);
    const g = bearingGroup([e('old-continuous-stand', '2026-11-24T11:05:00', oc('20 MM'))], 'route');
    expect(g.latest).toHaveLength(6);
    expect(g.notRunning).toEqual([]);
  });
});
