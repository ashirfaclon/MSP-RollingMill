/**
 * Report Builder, the RMD ready-made formats' backend (the user, 12 Dec 2026: "build the formats which have no
 * blockers"). Made-up entries and figures only.
 *   - one row per QC sample: the entries the plant dated on the report date and marked the picked shift (the QC lab's
 *     shifts are 08:00–20:00, an hour off the mill's), one size by its number, in time order;
 *   - a Day-shift entry timed before the mill's day start is that morning, not the next;
 *   - the costing table as figures, cell for cell what the dashboard's table shows.
 */
import { describe, expect, test } from 'vitest';
import type { RmdCostingReport } from '../../src/contracts';
import { entryTime, pickRows, timedEntries, validRows } from '../../src/modules/reports/engine';
import { costingTotals } from '../../src/modules/reports/sources';

const ist = (s: string) => Date.parse(`${s}:00+05:30`);
const day = { from: ist('2026-12-07T09:00'), to: ist('2026-12-08T09:00') };

describe('QC samples, one row each', () => {
  const rows = [
    { result: { date: '2026-12-07', time: '08:00 AM- 09:00AM', shift: 'Day', 'size-mm': '16 mm', ys: 560 }, createdAt: '2026-12-07T04:00:00Z' },
    { result: { date: '2026-12-07', time: '07:00 PM- 08:00PM', shift: 'Day', 'size-mm': '25MM', ys: 571 }, createdAt: '2026-12-07T15:00:00Z' },
    { result: { date: '2026-12-07', time: '01:00 AM- 02:00AM', shift: 'Night', 'size-mm': '16', ys: 580 }, createdAt: '2026-12-07T21:00:00Z' },
    { result: { date: '2026-12-08', time: '10:00 AM- 11:00AM', shift: 'Day', 'size-mm': '16 mm', ys: 999 }, createdAt: '2026-12-08T06:00:00Z' },
    { result: { date: '2026-12-07', time: '11:00 AM- 12:00PM', shift: 'Day', 'size-mm': '16 mm', ys: 1, remarks: 'test' }, createdAt: '2026-12-07T06:00:00Z' },
  ];
  const all = timedEntries('rmd', rows).map((e) => ({ form: 'qc', e }));
  const req = { forms: ['qc'], fields: ['ys', 'size-mm'], ...day, date: '2026-12-07', sizeField: 'size-mm' };

  test('the report date\'s entries in time order — the test entry and the next day\'s left out', () => {
    expect(pickRows(all, req).map((r) => r.v.ys)).toEqual([560, 571, 580]);
    expect(pickRows(all, req)[0]).toMatchObject({ form: 'qc', date: '2026-12-07' });
  });

  test('a shift as the plant marked it: the 08:00 sample is the Day shift\'s, though before the mill\'s 09:00', () => {
    expect(pickRows(all, { ...req, shift: 'Day' }).map((r) => r.v.ys)).toEqual([560, 571]);
    expect(pickRows(all, { ...req, shift: 'Night' }).map((r) => r.v.ys)).toEqual([580]);
  });

  test('one size by its number: "16 mm", "16" are one size, "25MM" another', () => {
    expect(pickRows(all, { ...req, size: '16' }).map((r) => r.v.ys)).toEqual([560, 580]);
    expect(pickRows(all, { ...req, size: '25' }).map((r) => r.v.ys)).toEqual([571]);
  });

  test('a Day-shift entry before the day start is that morning; a Night one the morning after', () => {
    expect(entryTime('rmd', { date: '2026-12-07', time: '08:00 AM- 09:00AM', shift: 'Day' }, 0)!.t).toBe(ist('2026-12-07T08:00'));
    expect(entryTime('rmd', { date: '2026-12-07', time: '01:00 AM- 02:00AM', shift: 'Night' }, 0)!.t).toBe(ist('2026-12-08T01:00'));
  });

  test('requests checked: forms, fields, a sane window, a real date and shift', () => {
    expect(validRows(req)).toBe(true);
    expect(validRows({ ...req, shift: 'Day' })).toBe(true);
    expect(validRows({ ...req, shift: 'C' })).toBe(false);
    expect(validRows({ ...req, date: '7 Dec' })).toBe(false);
    expect(validRows({ ...req, forms: [] })).toBe(false);
    expect(validRows({ ...req, to: req.from })).toBe(false);
  });
});

describe('the costing table as figures', () => {
  const line = (key: string, group: 'loss' | 'power' | 'other', o: Record<string, number | null>) =>
    ({ key, label: key, group, source: 'typed', rate: null, qty: null, rs: null, rsPerMt: null, ...o });
  const col = (billetMt: number, productionMt: number) => ({
    billetMt, productionMt,
    lines: [
      line('missRoll', 'loss', { qty: 40, pct: 0.48, rs: 240_000, rsPerMt: 28.99 }),
      line('power', 'power', { qty: 800_000, kwhPerMt: 100, rs: 4_800_000, rsPerMt: 600 }),
      line('roll', 'other', { rs: 800_000, rsPerMt: 100 }),
      line('coal', 'other', { qty: 200, kgPerMt: 100, rs: 2_000_000, rsPerMt: 1000 }),
    ],
    totals: { lossPerMt: 28.99, otherPerMt: 1100, conversionPerMt: 1728.99 },
  });
  const report = { from: '2026-11-01', to: '2026-11-30', months: [], missing: [], columns: { online: col(8280, 8000), offline: col(2080, 2000), all: col(10_360, 10_000) } } as unknown as RmdCostingReport;

  test('each row\'s Mt column as the table shows it: a loss\'s MT, power\'s kWh/MT, the month\'s ₹ for the rest', () => {
    const t = costingTotals(report);
    expect(t).toMatchObject({
      online_billetMt: 8280, online_productionMt: 8000, online_conversionPerMt: 1728.99,
      online_missRoll_mt: 40, online_missRoll_pct: 0.48, online_missRoll_rsPerMt: 28.99,
      online_power_mt: 100, online_power_rsPerMt: 600,
      online_roll_mt: 800_000, offline_coal_mt: 2_000_000, offline_coal_kgPerMt: 100,
    });
    expect('online_power_pct' in t).toBe(false);
  });
});
