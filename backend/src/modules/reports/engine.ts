/**
 * Report Builder value engine: one value per (source, aggregation, window). Ported from the MSP Pellet dashboard's
 * report builder (branch V3, 6270fe5, backend/src/reports/engine.ts); the aggregation rules are Pellet's, unchanged:
 *
 *   - Historian values are read as PLANT-HOUR statistics, once per field for the union of every window asked for, then
 *     aggregated here — a day reads the same alone or inside a month, a month is never the mean of its days.
 *   - Only complete hours count; a window that has not started is empty (null).
 *   - A source that fails becomes a warning. The run still answers.
 *
 * Ours on top (plan §3–5):
 *   - every read goes through this dashboard's Influx guard (integrations/influx.ts collect), measurement + Unit + Group;
 *   - a form entry is placed by its own Date (the plant day), then its time or shift within that day — the dashboard's
 *     rule ("Date is the day the readings are for", asset.service.ts) with each mill's day start and shifts;
 *   - text values (OK, GOOD, remarks) answer first / last / count;
 *   - ERP and dashboard KPIs answer whole plant days only; for part of a day they are empty, with a warning.
 */
import type { Env } from '../../config/env';
import { collect, esc, queryApi } from '../../integrations/influx';
import { historianConfigured } from '../../integrations/historian/client';
import { fetchFormEntries, num, type InsightEntry } from '../../integrations/logbook/client';
import { getCatalogue, resolveId, type Resolved } from './catalogue';
import { DAY_MS, REPORT_MILLS, dayStartMs, wholeDays, type ReportMill } from './mills';
import { KPI_REPORTS, erpDaily, erpRows, type Rolling } from './sources';

export const HOUR = 3_600_000;
const IST_MS = 330 * 60_000;
/** Plant hours start on the IST hour, xx:30 UTC. */
const GRID_OFFSET = 30 * 60_000;
const MAX_SPAN_MS = 400 * DAY_MS;

export const hourFloor = (ms: number) => Math.floor((ms - GRID_OFFSET) / HOUR) * HOUR + GRID_OFFSET;
export const hourCeil = (ms: number) => Math.ceil((ms - GRID_OFFSET) / HOUR) * HOUR + GRID_OFFSET;

export type CellValue = number | string | null;

/* --------------------------------------------------------------- aggregation (Pellet's) */

type Fn = 'mean' | 'min' | 'max' | 'first' | 'last';
export function fnsFor(agg: string): Fn[] {
  switch (agg.split(':')[0]) {
    case 'min': return ['min'];
    case 'max': return ['max'];
    case 'range': return ['min', 'max'];
    case 'first': return ['first'];
    case 'last': return ['last'];
    default: return ['mean'];
  }
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const std = (v: number[]) => { const m = mean(v); return Math.sqrt(v.reduce((q, x) => q + (x - m) ** 2, 0) / v.length); };

/** A window's value from its hours; every hour weighs the same, so a total is Σ hourly mean × 1 h. */
export function aggregateHours(stat: (fn: Fn) => number[], agg: string): number | null {
  const [fn, a, b] = agg.split(':');
  const m = () => stat('mean');
  switch (fn) {
    case 'min': { const v = stat('min'); return v.length ? Math.min(...v) : null; }
    case 'max': { const v = stat('max'); return v.length ? Math.max(...v) : null; }
    case 'range': { const lo = stat('min'), hi = stat('max'); return lo.length && hi.length ? Math.max(...hi) - Math.min(...lo) : null; }
    case 'first': { const v = stat('first'); return v.length ? v[0] : null; }
    case 'last': { const v = stat('last'); return v.length ? v[v.length - 1] : null; }
    case 'total': case 'sum': { const v = m(); return v.length ? v.reduce((x, y) => x + y, 0) : null; }
    case 'count': return m().length;
    case 'std': { const v = m(); return v.length ? std(v) : null; }
    case 'runhrs': { const v = m(); return v.length ? v.filter((x) => x > Number(a)).length : null; }
    case 'inband': { const v = m(); return v.length ? (v.filter((x) => x >= Number(a) && x <= Number(b)).length / v.length) * 100 : null; }
    default: { const v = m(); return v.length ? mean(v) : null; }
  }
}

/** A window's value from its samples, oldest first. Text answers first / last / count only. */
export function aggregateSamples(vals: (number | string)[], agg: string): CellValue {
  const [fn, a, b] = agg.split(':');
  if (!vals.length) return fn === 'count' ? 0 : null;
  if (fn === 'first') return vals[0];
  if (fn === 'last') return vals[vals.length - 1];
  if (fn === 'count') return vals.length;
  const v = vals.filter((x): x is number => typeof x === 'number');
  if (!v.length) return null;
  switch (fn) {
    case 'sum': case 'total': return v.reduce((x, y) => x + y, 0);
    case 'min': return Math.min(...v);
    case 'max': return Math.max(...v);
    case 'range': return Math.max(...v) - Math.min(...v);
    case 'std': return std(v);
    case 'runhrs': return v.filter((x) => x > Number(a)).length;
    case 'inband': return (v.filter((x) => x >= Number(a) && x <= Number(b)).length / v.length) * 100;
    default: return mean(v);
  }
}

/* ------------------------------------------------------------------ historian */

type Series = Extract<Resolved, { src: 'influx' }>;
const seriesKey = (s: Series) => `${s.measurement}|${s.unit}|${s.group ?? ''}|${s.field}`;
const BATCH = 20;

/** Hourly statistics already read, per series|fn. A past hour never changes; the whole cache is dropped past the cap. */
const hourCache = new Map<string, { known: Set<number>; vals: Map<number, number> }>();
const CACHE_CAP = 1_500_000;
let cachedPoints = 0;

const tokenOf = (env: Env) => env.influxToken ?? `${env.influxUser}:${env.influxPassword ?? ''}`;

async function queryHourly(env: Env, batch: Series[], fn: Fn, fromMs: number, toMs: number): Promise<Map<string, Map<number, number>>> {
  const chain = batch.map((s) => `(r.Unit == "${esc(s.unit)}"${s.group ? ` and r.Group == "${esc(s.group)}"` : ''} and r._field == "${esc(s.field)}")`).join(' or ');
  const flux = `
from(bucket: "${esc(env.influxBucket!)}")
  |> range(start: time(v: ${fromMs * 1_000_000}), stop: time(v: ${toMs * 1_000_000}))
  |> filter(fn: (r) => r._measurement == "${esc(batch[0].measurement)}")
  |> filter(fn: (r) => ${chain})
  |> aggregateWindow(every: 1h, offset: 30m, fn: ${fn}, createEmpty: false, timeSrc: "_start")
  |> keep(columns: ["Unit", "Group", "_field", "_value", "_time"])`;
  const out = new Map<string, Map<number, number>>(batch.map((s) => [seriesKey(s), new Map()]));
  const q = queryApi(env.influxUrl!, tokenOf(env), env.influxOrg, 45_000);
  for (const o of await collect<{ Unit?: string; Group?: string; _field: string; _value: unknown; _time: string }>(q, flux)) {
    const v = Number(o._value);
    if (!Number.isFinite(v)) continue;
    const hit = batch.find((s) => s.unit === String(o.Unit ?? '') && s.field === o._field && (!s.group || s.group === String(o.Group ?? '')));
    if (hit) out.get(seriesKey(hit))!.set(hourFloor(Date.parse(o._time)), v);
  }
  return out;
}

interface InfluxNeed { s: Series; fn: Fn; fromMs: number; toMs: number }

async function loadInflux(env: Env, needs: InfluxNeed[], nowMs: number, warnings: Set<string>): Promise<void> {
  if (!needs.length) return;
  if (!historianConfigured(env)) { warnings.add('Plant historian connection not configured — tag values are blank'); return; }
  if (cachedPoints > CACHE_CAP) { hourCache.clear(); cachedPoints = 0; }
  const lastComplete = hourFloor(nowMs);
  // measurement|fn → series → [first missing hour, last missing hour]
  const groups = new Map<string, Map<string, { s: Series; lo: number; hi: number }>>();
  for (const n of needs) {
    const c = hourCache.get(`${seriesKey(n.s)}|${n.fn}`);
    let lo = Infinity, hi = -Infinity;
    for (let h = hourCeil(n.fromMs); h < Math.min(n.toMs, lastComplete); h += HOUR) {
      if (c?.known.has(h)) continue;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    if (lo === Infinity) continue;
    const gk = `${n.s.measurement}|${n.fn}`;
    const g = groups.get(gk) ?? new Map();
    const prev = g.get(seriesKey(n.s));
    g.set(seriesKey(n.s), prev ? { s: n.s, lo: Math.min(prev.lo, lo), hi: Math.max(prev.hi, hi) } : { s: n.s, lo, hi });
    groups.set(gk, g);
  }
  // One query at a time from here: the Influx guard caps how many run at once across the whole dashboard anyway.
  for (const [gk, m] of groups) {
    const fn = gk.split('|')[1] as Fn;
    const list = [...m.values()];
    for (let i = 0; i < list.length; i += BATCH) {
      const part = list.slice(i, i + BATCH);
      const lo = Math.min(...part.map((x) => x.lo)), hi = Math.max(...part.map((x) => x.hi)) + HOUR;
      try {
        const res = await queryHourly(env, part.map((x) => x.s), fn, lo, hi);
        for (const { s } of part) {
          const ck = `${seriesKey(s)}|${fn}`;
          const c = hourCache.get(ck) ?? { known: new Set<number>(), vals: new Map<number, number>() };
          for (let h = lo; h < hi; h += HOUR) c.known.add(h);
          for (const [h, v] of res.get(seriesKey(s)) ?? []) { if (!c.vals.has(h)) cachedPoints++; c.vals.set(h, v); }
          hourCache.set(ck, c);
        }
      } catch (e) {
        warnings.add(`Historian read failed (${part.length} tag${part.length === 1 ? '' : 's'}): ${String((e as Error).message ?? e).slice(0, 160)}`);
      }
    }
  }
}

function influxValue(s: Series, agg: string, fromMs: number, toMs: number, nowMs: number): number | null {
  const end = Math.min(toMs, hourFloor(nowMs));
  if (end <= fromMs) return null;
  return aggregateHours((fn) => {
    const c = hourCache.get(`${seriesKey(s)}|${fn}`);
    const out: number[] = [];
    if (!c) return out;
    // Hours that START inside the window: a 12-hour shift is twelve hours wherever it begins.
    for (let h = hourCeil(fromMs); h < end; h += HOUR) { const v = c.vals.get(h); if (v !== undefined) out.push(v); }
    return out;
  }, agg);
}

/* -------------------------------------------------------------------- logbook */

export interface LabEntry {
  /** Sample instant: the entry's time within its plant day, else the middle of its shift or day. */
  t: number;
  grain: 'slot' | 'shift' | 'day' | 'entry';
  fromMs: number;
  toMs: number;
  res: Record<string, unknown>;
  created: number;
}

/** "07:00 AM", "7:00PM", "13:00", "08:00 AM- 09:00AM" (the first) → hours and minutes. */
export function parseClock(raw: unknown): { h: number; m: number } | null {
  const x = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i.exec(String(raw ?? '').trim());
  if (!x) return null;
  let h = +x[1];
  if (x[3]) { h %= 12; if (x[3].toUpperCase() === 'PM') h += 12; }
  return h < 24 && +x[2] < 60 ? { h, m: +x[2] } : null;
}

/** A form's Date as YYYY-MM-DD: "2026-11-02", "2026-11-02T00:00:00", "02-11-2026", "02/11/2026". */
export function formDate(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/** "Day", "DAY", "General" (the day-time general shift) → Day; "Night" → Night; anything else says nothing. */
const shiftOf = (raw: unknown): 'Day' | 'Night' | null => {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'day' || s === 'general' || s === 'day shift') return 'Day';
  if (s === 'night' || s === 'night shift') return 'Night';
  return null;
};

/**
 * Where an entry sits in time. Its Date is the plant day the readings are for and always decides the day (an entry is
 * often filed the next morning); within that day, its time — a date-time inside the day, or a clock ("08:00 AM- 09:00AM",
 * before the day start = the morning after) — else its shift, else the whole day.
 */
export function entryTime(mill: ReportMill, res: Record<string, unknown>, fallbackMs: number): Omit<LabEntry, 'res' | 'created'> | null {
  const date = formDate(res.date ?? res['date-time']);
  if (!date) return Number.isFinite(fallbackMs) && fallbackMs > 0 ? { t: fallbackMs, grain: 'entry', fromMs: fallbackMs, toMs: fallbackMs } : null;
  const day = dayStartMs(mill, date);
  const raw = res.time ?? res['hour-slot'] ?? res['time-slot'];
  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(raw ?? '').trim());
  if (iso) {
    const t = Date.parse(`${iso[1]}T${iso[2]}:${iso[3]}:00Z`) - IST_MS;
    if (t >= day && t < day + DAY_MS) return { t, grain: 'slot', fromMs: t, toMs: t + HOUR };
  } else {
    const clock = parseClock(raw);
    if (clock) {
      const startH = REPORT_MILLS[mill].dayStartHour;
      // Before the day start = the morning after (a night entry), unless the entry says it is a Day-shift one — the QC
      // lab's Day shift is 08:00–20:00, an hour before the mill's day.
      const early = clock.h + clock.m / 60 < startH && shiftOf(res.shift) !== 'Day';
      const t = Date.parse(`${date}T00:00:00Z`) - IST_MS + (clock.h * 60 + clock.m) * 60_000 + (early ? DAY_MS : 0);
      return { t, grain: 'slot', fromMs: t, toMs: t + HOUR };
    }
  }
  const sh = shiftOf(res.shift);
  if (sh) { const from = day + (sh === 'Night' ? 12 * HOUR : 0); return { t: from + 6 * HOUR, grain: 'shift', fromMs: from, toMs: from + 12 * HOUR }; }
  return { t: day + 12 * HOUR, grain: 'day', fromMs: day, toMs: day + DAY_MS };
}

/** An entry the plant marked as a test in any remarks box. */
const isTestEntry = (res: Record<string, unknown>) =>
  Object.entries(res).some(([k, v]) => /remark/i.test(k) && typeof v === 'string' && /\btest\b/i.test(v));

/** A form's entries, timed and oldest first; a whole-shift / whole-day entry filed twice keeps the later one. */
export function timedEntries(mill: ReportMill, rows: InsightEntry[]): LabEntry[] {
  const keep = new Map<string, LabEntry>();
  const free: LabEntry[] = [];
  for (const r of rows) {
    const res = r.result ?? {};
    if (isTestEntry(res)) continue;
    const created = Date.parse(String(r.createdAt ?? r.invocationTime ?? '')) || 0;
    const when = entryTime(mill, res, created);
    if (!when) continue;
    const e: LabEntry = { ...when, res, created };
    if (e.grain === 'slot' || e.grain === 'entry') { free.push(e); continue; }
    const k = `${e.grain}|${e.fromMs}`;
    const prev = keep.get(k);
    if (!prev || e.created > prev.created) keep.set(k, e);
  }
  return [...keep.values(), ...free].sort((a, b) => a.t - b.t);
}

const cellOf = (v: unknown): number | string | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  return num(v) ?? String(v).trim();
};

export function labRange(entries: LabEntry[], field: string, agg: string, fromMs: number, toMs: number): CellValue {
  const vals: (number | string)[] = [];
  for (const e of entries) {
    if (e.t < fromMs || e.t >= toMs) continue;
    const v = cellOf(e.res[field]);
    if (v !== null) vals.push(v);
  }
  const out = aggregateSamples(vals, agg);
  // A text column (OK, GOOD, FE-550D) has no average or total: the period's last entry, whatever was asked.
  return out === null && vals.length && vals.every((v) => typeof v === 'string') ? vals[vals.length - 1] : out;
}

/** The value for one sample time: entries filed for that time (averaged when several), else the shift / day entry covering it. */
export function labAt(entries: LabEntry[], field: string, atMs: number): CellValue {
  const slot: (number | string)[] = [];
  let cover: LabEntry | null = null;
  for (const e of entries) {
    const v = cellOf(e.res[field]);
    if (v === null) continue;
    if (e.grain === 'slot') { if (Math.abs(e.t - atMs) <= 30 * 60_000) slot.push(v); }
    else if (e.grain !== 'entry' && atMs >= e.fromMs && atMs < e.toMs && (!cover || e.created > cover.created)) cover = e;
  }
  if (slot.length) return slot.some((v) => typeof v === 'number') ? aggregateSamples(slot, 'avg') : slot[slot.length - 1];
  return cover ? cellOf(cover.res[field]) : null;
}

/* ------------------------------------------------------------------- entry rows */

/**
 * Every entry of one or more forms for a report date, one row each, in time order (plan §5 — the tensile and quality
 * sheets list each sample). As the plant reads its sheet ("Date:- 07-12-2026, Shift:- Day"): the entries the plant
 * dated that day and, if a shift is asked, marked that shift — not a clock window, since the QC lab's shifts run
 * 08:00–20:00, an hour off the mill's. An entry with no date is taken by its time in [from, to). Optionally one size:
 * the size field's number ("25 mm", "25MM", "25" are one size).
 */
export interface RowsRequest {
  forms: string[]; fields: string[]; from: number; to: number;
  date?: string | null; shift?: string | null; size?: string | null; sizeField?: string | null;
}
export interface EntryRow { form: string; t: number; date: string | null; v: Record<string, CellValue> }
export const ROWS_CAP = 500;

const sizeOf = (v: unknown): number | null => { const m = /\d+(?:\.\d+)?/.exec(String(v ?? '')); return m ? Number(m[0]) : null; };

export function validRows(r: unknown): r is RowsRequest {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  const strs = (v: unknown, max: number) => Array.isArray(v) && v.length > 0 && v.length <= max && v.every((x) => typeof x === 'string' && x.length <= 120);
  return strs(o.forms, 10) && strs(o.fields, 60) && okMs(o.from) && okMs(o.to) && (o.to as number) > (o.from as number)
    && (o.to as number) - (o.from as number) <= MAX_SPAN_MS
    && (o.size == null || (typeof o.size === 'string' && o.size.length <= 20)) && (o.sizeField == null || typeof o.sizeField === 'string')
    && (o.date == null || (typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date))) && (o.shift == null || o.shift === 'Day' || o.shift === 'Night');
}

export function pickRows(entries: { form: string; e: LabEntry }[], req: RowsRequest): EntryRow[] {
  const want = req.size && req.sizeField ? sizeOf(req.size) : null;
  const inReport = (e: LabEntry) => {
    const d = formDate(e.res.date);
    if (req.date && d) return d === req.date && (!req.shift || shiftOf(e.res.shift) === req.shift);
    return e.t >= req.from && e.t < req.to;
  };
  return entries
    .filter(({ e }) => inReport(e) && (want === null || sizeOf(e.res[req.sizeField!]) === want))
    .sort((a, b) => a.e.t - b.e.t || a.e.created - b.e.created)
    .slice(0, ROWS_CAP)
    .map(({ form, e }) => ({ form, t: e.t, date: formDate(e.res.date), v: Object.fromEntries(req.fields.map((f) => [f, cellOf(e.res[f])])) }));
}

export async function runRows(env: Env, mill: ReportMill, req: RowsRequest, nowMs = Date.now()): Promise<{ rows: EntryRow[]; warnings: string[]; durationMs: number }> {
  const t0 = Date.now();
  const forms = new Map(Object.values((await getCatalogue(env, mill)).forms).map((f) => [f.key, f.slug]));
  const warnings: string[] = [];
  const all: { form: string; e: LabEntry }[] = [];
  await Promise.all(req.forms.map(async (key) => {
    const tag = forms.get(key) ?? key.replace('_', '/');
    const r = await fetchFormEntries(tag, req.from - 2 * DAY_MS, env, nowMs);
    if (!r.ok) { warnings.push(`Logbook: ${r.message}`); return; }
    for (const e of timedEntries(mill, r.rows)) all.push({ form: key, e });
  }));
  const rows = pickRows(all, req);
  if (rows.length === ROWS_CAP) warnings.push(`Only the first ${ROWS_CAP} entries are listed`);
  return { rows, warnings, durationMs: Date.now() - t0 };
}

/* ------------------------------------------------------------------------ run */

export type ValueRequest =
  /** A catalogue id aggregated over a window. */
  | { k: string; kind: 'tag'; id: string; agg: string; from: number; to: number }
  /** A logbook form field aggregated over a window. */
  | { k: string; kind: 'lab'; form: string; field: string; group?: string | null; agg?: string; from: number; to: number }
  /** A logbook form field at one sample time. */
  | { k: string; kind: 'labAt'; form: string; field: string; group?: string | null; at: number };

export interface RunResult { values: Record<string, CellValue>; warnings: string[]; durationMs: number }

const okMs = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function validRequest(r: unknown): r is ValueRequest {
  if (!r || typeof r !== 'object') return false;
  const o = r as Record<string, unknown>;
  if (typeof o.k !== 'string' || o.k.length > 400) return false;
  if (o.kind === 'tag') return typeof o.id === 'string' && typeof o.agg === 'string' && okMs(o.from) && okMs(o.to);
  if (o.kind === 'lab') return typeof o.form === 'string' && typeof o.field === 'string' && okMs(o.from) && okMs(o.to);
  if (o.kind === 'labAt') return typeof o.form === 'string' && typeof o.field === 'string' && okMs(o.at);
  return false;
}

export async function runValues(env: Env, mill: ReportMill, requests: ValueRequest[], nowMs = Date.now()): Promise<RunResult> {
  const t0 = Date.now();
  const warnings = new Set<string>();
  const values: Record<string, CellValue> = {};

  // The builder names a form by its key; the key → tag map comes from the catalogue (a key it no longer lists: its
  // tag spelled back, "a_b" → "a/b").
  const formsByKey = new Map(Object.values((await getCatalogue(env, mill)).forms).map((f) => [f.key, f.slug]));
  const tagOf = (key: string) => formsByKey.get(key) ?? key.replace('_', '/');

  type Plan =
    | { k: string; src: 'influx'; s: Series; agg: string; from: number; to: number }
    | { k: string; src: 'lab'; tag: string; field: string; agg: string; from: number; to: number }
    | { k: string; src: 'labAt'; tag: string; field: string; at: number }
    | { k: string; src: 'erp'; field: string; rolling: Rolling; agg: string; from: number; to: number }
    | { k: string; src: 'kpi'; report: string; rolling: Rolling; field: string; from: number; to: number };
  const plans: Plan[] = [];
  const needs: InfluxNeed[] = [];
  const labSince = new Map<string, number>();
  const wantLab = (tag: string, fromMs: number) => labSince.set(tag, Math.min(labSince.get(tag) ?? Infinity, fromMs));

  for (const r of requests) {
    values[r.k] = null;
    if (r.kind === 'labAt') {
      const tag = tagOf(r.form);
      plans.push({ k: r.k, src: 'labAt', tag, field: r.field, at: r.at });
      wantLab(tag, r.at - DAY_MS);
      continue;
    }
    if (r.to <= r.from) continue;
    if (r.to - r.from > MAX_SPAN_MS) { warnings.add('A window longer than 400 days was skipped'); continue; }
    if (r.kind === 'lab') {
      const tag = tagOf(r.form);
      plans.push({ k: r.k, src: 'lab', tag, field: r.field, agg: r.agg ?? 'avg', from: r.from, to: r.to });
      wantLab(tag, r.from);
      continue;
    }
    const src = await resolveId(env, mill, r.id);
    if (!src) { warnings.add(`Source "${r.id}" is not in the ${REPORT_MILLS[mill].line} catalogue any more`); continue; }
    if (src.src === 'influx') {
      plans.push({ k: r.k, src: 'influx', s: src, agg: r.agg, from: r.from, to: r.to });
      for (const fn of fnsFor(r.agg)) needs.push({ s: src, fn, fromMs: r.from, toMs: r.to });
    } else if (src.src === 'logbook') {
      plans.push({ k: r.k, src: 'lab', tag: src.tag, field: src.field, agg: r.agg, from: r.from, to: r.to });
      wantLab(src.tag, r.from);
    } else if (src.src === 'erp') {
      plans.push({ k: r.k, src: 'erp', field: src.field, rolling: src.rolling, agg: r.agg, from: r.from, to: r.to });
    } else {
      plans.push({ k: r.k, src: 'kpi', report: src.report, rolling: src.rolling, field: src.field, from: r.from, to: r.to });
    }
  }

  // Load each source once.
  const entries = new Map<string, LabEntry[]>();
  await Promise.all([
    loadInflux(env, needs, nowMs, warnings),
    (async () => {
      const tags = [...labSince];
      // A few forms at a time; an entry is filed after its date, so the read starts two days before the window.
      for (let i = 0; i < tags.length; i += 4) {
        await Promise.all(tags.slice(i, i + 4).map(async ([tag, from]) => {
          const r = await fetchFormEntries(tag, from - 2 * DAY_MS, env, nowMs);
          if (!r.ok) { warnings.add(`Logbook: ${r.message}`); return; }
          entries.set(tag, timedEntries(mill, r.rows));
        }));
      }
    })(),
  ]);

  const erp = plans.some((p) => p.src === 'erp') ? erpRows(env, mill) : null;
  if (plans.some((p) => p.src === 'erp') && !erp) warnings.add('ERP log sheet not synced yet — ERP values are blank');
  const kpiMemo = new Map<string, Promise<Record<string, unknown> | null>>();
  const kpiTotals = (report: string, rolling: Rolling, from: string, to: string) => {
    const key = `${report}|${rolling}|${from}|${to}`;
    let p = kpiMemo.get(key);
    if (!p) {
      const rep = KPI_REPORTS[mill].find((x) => x.key === report);
      p = rep ? rep.run(env, from, to, rolling).catch((e) => { warnings.add(`Dashboard ${rep.label}: ${String((e as Error).message ?? e).slice(0, 120)}`); return null; }) : Promise.resolve(null);
      kpiMemo.set(key, p);
    }
    return p;
  };

  for (const p of plans) {
    if (p.src === 'influx') values[p.k] = influxValue(p.s, p.agg, p.from, p.to, nowMs);
    else if (p.src === 'lab') values[p.k] = p.from >= nowMs ? null : labRange(entries.get(p.tag) ?? [], p.field, p.agg, p.from, p.to);
    else if (p.src === 'labAt') values[p.k] = p.at > nowMs ? null : labAt(entries.get(p.tag) ?? [], p.field, p.at);
    else {
      const days = wholeDays(mill, p.from, p.to);
      if (!days) { warnings.add(`${p.src === 'erp' ? 'ERP' : 'Dashboard'} figures are one per plant day — a shift or an hour has none`); continue; }
      if (p.src === 'erp') values[p.k] = erp ? aggregateSamples(erpDaily(erp.rows, p.field, days.from, days.to, p.rolling), p.agg || 'sum') : null;
      else {
        const v = (await kpiTotals(p.report, p.rolling, days.from, days.to))?.[p.field];
        values[p.k] = typeof v === 'number' && Number.isFinite(v) ? v : null;
      }
    }
  }
  return { values, warnings: [...warnings], durationMs: Date.now() - t0 };
}
