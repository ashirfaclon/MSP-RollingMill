/**
 * RMD PM on time (the user, 12 Dec 2026): the ERP entry is made days after the work, so a PM closed within 7 days of
 * its due date is on time — due Mon 7 Dec, closed up to Mon 14 Dec = on time, from 15 Dec late. Inside its 7 days a
 * PM counts once done and is pending until then; not done after them is late. HSM, LSM and RMS keep the strict rule.
 * Made-up counts.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Env } from '../../src/config/env';
import type { ErpPmDay } from '../../src/integrations/erp/cache';
import { pmReport } from '../../src/modules/pm/pm.service';

let dir: string;
const env = () => ({
  influxUrl: null, influxOrg: null, influxBucket: null, influxToken: null, influxUser: null, influxPassword: null,
  emsInfluxUrl: null, emsInfluxOrg: null, emsInfluxBucket: 'EMS Data', emsInfluxToken: null,
  erpDsn: null, erpUser: null, erpPassword: null, erpOracleClientDir: null, erpCacheDir: dir,
  iosenseBearer: null, iosenseBase: 'http://127.0.0.1:9', iosenseOrg: 'https://iosense.io', logbookInsightId: null,
  pollIntervalSeconds: 60,
}) as Env;
const put = (mill: string, days: ErpPmDay[]) =>
  writeFileSync(path.join(dir, `erp-pm-${mill}.json`), JSON.stringify({ mill, syncedAt: 'x', source: 'x', equipment: 9, days, breakdowns: [], workOrders: [] }));

beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'pm-grace-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the user\'s example: one PM due Mon 7 Dec', () => {
  test('not done: pending up to 14 Dec, late from 15 Dec', () => {
    put('rmd', [{ date: '2026-12-07', due: 1, done: 0, doneOnTime: 0, doneWithin7Days: 0 }]);
    const on14 = pmReport(env(), 'rmd', '2026-12-01', '2026-12-31', '2026-12-14').pm;
    expect(on14).toMatchObject({ graceDays: 7, due: 0, pending: 1, onTimePct: null });
    const on15 = pmReport(env(), 'rmd', '2026-12-01', '2026-12-31', '2026-12-15');
    expect(on15.pm).toMatchObject({ due: 1, doneOnTime: 0, pending: 0, onTimePct: 0 });
    expect(on15.months[0]).toMatchObject({ due: 1, open: 1, pending: 0 });
  });

  test('closed on 14 Dec (within 7 days): on time', () => {
    put('rmd', [{ date: '2026-12-07', due: 1, done: 1, doneOnTime: 0, doneWithin7Days: 1 }]);
    expect(pmReport(env(), 'rmd', '2026-12-01', '2026-12-31', '2026-12-20').pm).toMatchObject({ due: 1, doneOnTime: 1, onTimePct: 100 });
  });

  test('closed on 15 Dec or later: late', () => {
    put('rmd', [{ date: '2026-12-07', due: 1, done: 1, doneOnTime: 0, doneWithin7Days: 0 }]);
    const r = pmReport(env(), 'rmd', '2026-12-01', '2026-12-31', '2026-12-20');
    expect(r.pm).toMatchObject({ due: 1, done: 1, doneOnTime: 0, onTimePct: 0 });
    expect(r.months[0]).toMatchObject({ doneLate: 1, open: 0 });
  });
});

describe('a month on 15 Dec', () => {
  const DAYS: ErpPmDay[] = [
    { date: '2026-12-07', due: 4, done: 4, doneOnTime: 1, doneWithin7Days: 3 },   // window over: 3 on time, 1 late
    { date: '2026-12-08', due: 2, done: 1, doneOnTime: 1, doneWithin7Days: 1 },   // window open: 1 on time, 1 pending
    { date: '2026-12-14', due: 3, done: 0, doneOnTime: 0, doneWithin7Days: 0 },   // window open: 3 pending
    { date: '2026-12-15', due: 1, done: 1, doneOnTime: 1, doneWithin7Days: 1 },   // due today, done: on time
    { date: '2026-12-16', due: 5, done: 0, doneOnTime: 0, doneWithin7Days: 0 },   // not due yet
  ];

  test('RMD: judged PM, done PM inside the window, the rest pending', () => {
    put('rmd', DAYS);
    const r = pmReport(env(), 'rmd', '2026-12-01', '2026-12-31', '2026-12-15');
    expect(r.pm).toMatchObject({ asOf: '2026-12-15', due: 6, done: 6, doneOnTime: 5, pending: 4 });
    expect(r.pm.onTimePct).toBeCloseTo(83.33, 2);
    expect(r.months).toEqual([{ month: '2026-12', due: 6, doneOnTime: 5, doneLate: 1, open: 0, pending: 4 }]);
  });

  test('LSM: unchanged — on time by the due date, up to yesterday, nothing pending', () => {
    put('lsm', DAYS);
    const r = pmReport(env(), 'lsm', '2026-12-01', '2026-12-31', '2026-12-15');
    expect(r.pm).toMatchObject({ asOf: '2026-12-14', graceDays: 0, due: 9, done: 5, doneOnTime: 2, pending: 0 });
    expect(r.months[0]).toMatchObject({ doneLate: 3, open: 4, pending: 0 });
  });

  test('a file synced before the 7-day count: the strict count until the next sync', () => {
    put('rmd', DAYS.map(({ doneWithin7Days: _, ...d }) => d));
    expect(pmReport(env(), 'rmd', '2026-12-01', '2026-12-07', '2026-12-15').pm).toMatchObject({ due: 4, doneOnTime: 1 });
  });
});
