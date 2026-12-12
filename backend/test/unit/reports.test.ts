/**
 * Report Builder backend (docs/REPORT_BUILDER_PLAN.md, the user 12 Dec 2026). Made-up entries and figures only.
 *   - day and shifts as the dashboard: RMD 09:00, Day 09:00–21:00, Night 21:00–09:00; RMS 09:30;
 *   - a form entry sits in its Date's plant day, then at its time or shift; a clock before the day start is the morning after;
 *   - text values answer first / last / count; test entries are left out;
 *   - ERP and KPI figures are whole plant days only; a quantity adds up, a percentage averages;
 *   - templates: versions, private to their owner, blank overrides on linked cells dropped;
 *   - /api/reports/<mill> is that mill's, for the per-mill access check.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Env } from '../../src/config/env';
import { millOfPath } from '../../src/modules/auth/access';
import { fieldsFromEntries, formFieldUnit, parseId } from '../../src/modules/reports/catalogue';
import { aggregateSamples, entryTime, formDate, labAt, labRange, parseClock, timedEntries } from '../../src/modules/reports/engine';
import { dayStartMs, millOfForm, shiftsOf, wholeDays } from '../../src/modules/reports/mills';
import { erpDaily, erpIsLevel, kpiFields, kpiLabel, kpiUnit, type ErpDayRow } from '../../src/modules/reports/sources';
import { canSee, deleteTemplate, getTemplate, listTemplates, saveTemplate } from '../../src/modules/reports/store';

const H = 3_600_000;
/** Epoch ms of an IST wall-clock time. */
const ist = (s: string) => Date.parse(`${s}:00+05:30`);

describe('day and shifts as the dashboard', () => {
  test('two 12-hour shifts from each mill\'s day start', () => {
    expect(shiftsOf('rmd')).toEqual([{ k: 'Day', label: 'Day shift', s: '09:00', e: '21:00' }, { k: 'Night', label: 'Night shift', s: '21:00', e: '09:00' }]);
    expect(shiftsOf('hsm').map((s) => s.s)).toEqual(['08:00', '20:00']);
    expect(shiftsOf('rms').map((s) => s.s)).toEqual(['09:30', '21:30']);
    expect(dayStartMs('rmd', '2026-12-08')).toBe(ist('2026-12-08T09:00'));
    expect(dayStartMs('rms', '2026-12-08')).toBe(ist('2026-12-08T09:30'));
  });

  test('whole plant days only: a day or a month yes, a shift no', () => {
    const d = dayStartMs('rmd', '2026-12-08');
    expect(wholeDays('rmd', d, d + 24 * H)).toEqual({ from: '2026-12-08', to: '2026-12-08' });
    expect(wholeDays('rmd', dayStartMs('rmd', '2026-12-01'), dayStartMs('rmd', '2027-01-01'))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(wholeDays('rmd', d, d + 12 * H)).toBeNull();
    expect(wholeDays('rmd', d + H, d + 25 * H)).toBeNull();
  });

  test('forms go to their mill by name; dashboard-only forms to none', () => {
    expect(millOfForm('tmt-qc-lab/new-stand-side')).toBe('rmd');
    expect(millOfForm('production-plan/rmd-rolling-plan')).toBe('rmd');
    expect(millOfForm('electrical-hsm/power-consumption')).toBe('hsm');
    expect(millOfForm('electrical-logbook/mill-load-log-sheet')).toBe('lsm');
    expect(millOfForm('rms-mechanical/drive-temp')).toBe('rms');
    expect(millOfForm('ca-inputs/rmd-costing')).toBeNull();
    expect(millOfForm('pellet')).toBeNull();
  });

  test('/api/reports/<mill> is that mill\'s — the per-mill access check refuses another mill', () => {
    expect(millOfPath('/api/reports/rmd/values')).toBe('rmd');
    expect(millOfPath('/api/reports/hsm/templates/t1')).toBe('hsm');
  });
});

describe('form entries in time', () => {
  test('the form\'s dates and clocks as the plant writes them', () => {
    expect(formDate('2026-12-07')).toBe('2026-12-07');
    expect(formDate('07-12-2026')).toBe('2026-12-07');
    expect(parseClock('08:00 AM- 09:00AM')).toEqual({ h: 8, m: 0 });
    expect(parseClock('7:30PM')).toEqual({ h: 19, m: 30 });
    expect(parseClock('Day')).toBeNull();
  });

  test('a QC slot before 09:00 is the morning after, still in its Date\'s plant day', () => {
    const e = entryTime('rmd', { date: '2026-12-07', time: '07:00 AM- 08:00AM', shift: 'Night' }, 0)!;
    expect(e).toMatchObject({ grain: 'slot', t: ist('2026-12-08T07:00') });
    expect(entryTime('rmd', { date: '2026-12-07', time: '10:00 AM- 11:00AM' }, 0)!.t).toBe(ist('2026-12-07T10:00'));
  });

  test('a date-time inside the plant day places the entry; one outside it (when the form was filled) does not', () => {
    expect(entryTime('rmd', { date: '2026-11-02', time: '2026-11-02T11:00:00' }, 0)).toMatchObject({ grain: 'slot', t: ist('2026-11-02T11:00') });
    // Filled two days later: the Date decides, the whole day.
    expect(entryTime('rmd', { date: '2026-10-30', time: '2026-11-01T17:29:00', shift: 'GENERAL' }, 0))
      .toMatchObject({ grain: 'shift', fromMs: ist('2026-10-30T09:00'), toMs: ist('2026-10-30T21:00') });
  });

  test('shift, then whole day; no date = the submission time', () => {
    expect(entryTime('rmd', { date: '2026-12-07', shift: 'Night' }, 0)).toMatchObject({ grain: 'shift', fromMs: ist('2026-12-07T21:00'), toMs: ist('2026-12-08T09:00') });
    expect(entryTime('hsm', { date: '2026-12-07', shift: 'B' }, 0)).toMatchObject({ grain: 'day', fromMs: ist('2026-12-07T08:00') });
    expect(entryTime('rmd', { remarks: 'ok' }, 1234)).toMatchObject({ grain: 'entry', t: 1234 });
  });

  const rows = [
    { result: { date: '2026-12-07', time: '10:00 AM- 11:00AM', ys: 560, grade: 'FE-550D', remarks: 'ok' }, createdAt: '2026-12-07T06:00:00Z' },
    { result: { date: '2026-12-07', time: '11:00 AM- 12:00PM', ys: '580', grade: 'FE-500', remarks: '' }, createdAt: '2026-12-07T07:00:00Z' },
    { result: { date: '2026-12-07', time: '12:00 PM- 01:00PM', ys: 9999, grade: 'X', remarks: 'Test entry' }, createdAt: '2026-12-07T08:00:00Z' },
    { result: { date: '2026-12-07', time: '07:00 AM- 08:00AM', ys: 600, grade: 'FE-550D' }, createdAt: '2026-12-08T03:00:00Z' },
  ];
  const day = { from: ist('2026-12-07T09:00'), to: ist('2026-12-08T09:00') };

  test('numbers average, text gives first / last / count (else its last); the test entry is left out', () => {
    const es = timedEntries('rmd', rows);
    expect(es).toHaveLength(3);
    expect(labRange(es, 'ys', 'avg', day.from, day.to)).toBe(580);
    expect(labRange(es, 'ys', 'max', day.from, day.to)).toBe(600);
    expect(labRange(es, 'grade', 'first', day.from, day.to)).toBe('FE-550D');
    expect(labRange(es, 'grade', 'last', day.from, day.to)).toBe('FE-550D');
    expect(labRange(es, 'grade', 'count', day.from, day.to)).toBe(3);
    // Text has no average: the last entry, whatever the cell asks for (the builder's default is Average).
    expect(labRange(es, 'grade', 'avg', day.from, day.to)).toBe('FE-550D');
    expect(labRange(es, 'grade', 'avg', day.from, day.from + 3 * H)).toBe('FE-500');
    // The Day shift holds the two morning slots, the Night the 07:00 one.
    expect(labRange(es, 'ys', 'avg', day.from, day.from + 12 * H)).toBe(570);
    expect(labRange(es, 'ys', 'avg', day.from + 12 * H, day.to)).toBe(600);
    expect(labAt(es, 'ys', ist('2026-12-07T11:00'))).toBe(580);
  });

  test('a whole-day entry filed twice keeps the later one', () => {
    const es = timedEntries('rmd', [
      { result: { date: '2026-12-07', kwh: 100 }, createdAt: '2026-12-07T10:00:00Z' },
      { result: { date: '2026-12-07', kwh: 120 }, createdAt: '2026-12-08T10:00:00Z' },
    ]);
    expect(labRange(es, 'kwh', 'sum', day.from, day.to)).toBe(120);
  });

  test('aggregations over samples', () => {
    expect(aggregateSamples([], 'count')).toBe(0);
    expect(aggregateSamples([1, 2, 3, 'x'], 'sum')).toBe(6);
    expect(aggregateSamples([10, 20, 30], 'inband:15:30')).toBeCloseTo(66.667, 2);
  });
});

describe('form fields: numbers and text', () => {
  test('numeric when nearly always a number, else text; units from the field name', () => {
    const f = fieldsFromEntries([
      { date: '2026-12-07', 'yield-strength-n-mm': 560, grade: 'FE-550D', remarks: 'ok', 'water-pressure-kg-cm': 6 },
      { date: '2026-12-08', 'yield-strength-n-mm': '575', grade: 'FE-500', remarks: 'Front' },
    ]);
    // Date, time and shift are listed too (a sample's date of testing, an inspection's shift), as text.
    expect(Object.keys(f).sort()).toEqual(['date', 'grade', 'remarks', 'water-pressure-kg-cm', 'yield-strength-n-mm']);
    expect(f.date).toMatchObject({ text: true });
    expect(f['yield-strength-n-mm']).toMatchObject({ u: 'N/mm²', d: 2 });
    expect(f.grade).toMatchObject({ text: true, u: '' });
    expect(formFieldUnit('hot-water-c')).toBe('°C');
    expect(formFieldUnit('cross-sectional-area-mm')).toBe('mm²');
    expect(formFieldUnit('actual-kwh-vcb-1')).toBe('kWh');
  });
});

describe('ERP and dashboard KPIs: whole days', () => {
  const rows: ErpDayRow[] = [
    { date: '2026-12-07', mode: 'online', v: { INPUT_MT: 100, ROLLING_IN_TOTAL_PERCENTAGE: 90 } },
    { date: '2026-12-07', mode: 'offline', v: { INPUT_MT: 50, ROLLING_IN_TOTAL_PERCENTAGE: 80 } },
    { date: '2026-12-08', mode: 'online', v: { INPUT_MT: 120, ROLLING_IN_TOTAL_PERCENTAGE: 94 } },
    { date: '2026-12-09', mode: 'online', v: { INPUT_MT: 999, ROLLING_IN_TOTAL_PERCENTAGE: 1 } },
  ];
  test('a quantity adds the day\'s entries; a percentage averages them; per rolling', () => {
    expect(erpDaily(rows, 'INPUT_MT', '2026-12-07', '2026-12-08', 'all')).toEqual([150, 120]);
    expect(erpDaily(rows, 'INPUT_MT', '2026-12-07', '2026-12-08', 'offline')).toEqual([50]);
    expect(erpDaily(rows, 'ROLLING_IN_TOTAL_PERCENTAGE', '2026-12-07', '2026-12-08', 'all')).toEqual([85, 94]);
    expect(erpIsLevel('INPUT_MT')).toBe(false);
    expect(erpIsLevel('rollingInDeliveryPct')).toBe(true);
  });

  test('a report\'s figures, named in words', () => {
    expect(kpiFields({ key: 'x', label: 'y', days: 3, entryDays: 3, productionMt: 10, massYieldPct: null, note: 'z' })).toEqual(['productionMt', 'massYieldPct']);
    expect(kpiLabel('massYieldPct')).toBe('Mass yield %');
    expect(kpiLabel('kwhPerMt')).toBe('kWh per MT');
    expect(kpiUnit('kwhPerMt')).toBe('kWh/MT');
    expect(kpiUnit('productionMt')).toBe('MT');
  });

  test('ERP and KPI ids read without the catalogue; another mill\'s are not this one\'s', () => {
    expect(parseId('rmd', 'erp.RMD.online.INPUT_MT')).toEqual({ src: 'erp', field: 'INPUT_MT', rolling: 'online' });
    expect(parseId('rmd', 'kpi.RMD.production.offline.massYieldPct')).toEqual({ src: 'kpi', report: 'production', rolling: 'offline', field: 'massYieldPct' });
    expect(parseId('lsm', 'kpi.LSM.production.online.productionMt')).toBeNull();
    expect(parseId('hsm', 'erp.RMD.all.INPUT_MT')).toBeNull();
  });
});

describe('templates on disk', () => {
  let dir: string;
  const env = () => ({ erpCacheDir: dir }) as Env;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'reports-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('a save bumps the version and keeps who saved before; the server owns owner and version', () => {
    const a = saveTemplate(env(), 'rmd', 't1', { name: 'Tensile', mode: 'format', version: 99, owner: 'someone' }, 'a@x', 1000);
    expect(a).toMatchObject({ ok: true, template: { version: 1, owner: 'a@x', updatedBy: 'a@x' } });
    const b = saveTemplate(env(), 'rmd', 't1', { name: 'Tensile v2', mode: 'format' }, 'b@x', 2000);
    expect(b).toMatchObject({ ok: true, template: { version: 2, owner: 'a@x', updatedBy: 'b@x', history: [{ version: 1, at: 1000, by: 'a@x' }] } });
    expect(getTemplate(env(), 'rmd', 't1')?.name).toBe('Tensile v2');
    // Each mill its own folder.
    expect(listTemplates(env(), 'hsm', 'a@x')).toEqual([]);
  });

  test('private to its owner; bad ids and nameless templates refused', () => {
    saveTemplate(env(), 'rmd', 'p1', { name: 'Mine', visibility: 'private' }, 'a@x');
    expect(listTemplates(env(), 'rmd', 'b@x')).toEqual([]);
    expect(saveTemplate(env(), 'rmd', 'p1', { name: 'Taken' }, 'b@x')).toMatchObject({ ok: false, status: 403 });
    expect(deleteTemplate(env(), 'rmd', 'p1', 'b@x')).toMatchObject({ ok: false, status: 403 });
    expect(saveTemplate(env(), 'rmd', '../x', { name: 'x' }, 'a@x')).toMatchObject({ ok: false, status: 400 });
    expect(saveTemplate(env(), 'rmd', 'x', { name: ' ' }, 'a@x')).toMatchObject({ ok: false, status: 400 });
    expect(canSee({ id: 'o', name: 'o', version: 1, visibility: 'private', owner: null }, 'b@x')).toBe(true);
    expect(deleteTemplate(env(), 'rmd', 'p1', 'a@x')).toMatchObject({ ok: true });
  });

  test('an empty value typed over a linked cell is dropped; text over it is kept', () => {
    const r = saveTemplate(env(), 'rmd', 'f1', {
      name: 'F', mode: 'format',
      blocks: [{ sheet: 0, rows: [{ r: 5 }], cols: [{ c: 2 }] }],
      cellBinds: { '0|1,1': {} },
      edits: { '0|5,2': { v: '' }, '0|1,1': { v: 'kept' }, '0|9,9': { v: '' } },
    }, 'a@x');
    expect(r.ok && r.template.edits).toEqual({ '0|1,1': { v: 'kept' }, '0|9,9': { v: '' } });
  });
});
