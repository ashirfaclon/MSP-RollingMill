/**
 * Report Builder: the two sources with one figure a day — the ERP log sheet and the dashboard's own KPIs.
 *
 *   ERP   every field of the mill's ERP Production Log Sheet the dashboard already fetches (the same cache files), per
 *         plant date. A quantity (MT, hours, kWh) adds up over the days; a percentage or rate is an average of the
 *         entries. HSM and RMD per rolling: Online, Offline, or both.
 *   KPI   the dashboard's report for the period, worked out by the dashboard's own code — so a report cell and the card
 *         on the dashboard can never disagree (plan §3, "same number everywhere"). The whole period is handed to the
 *         report, which adds tonnes before dividing, exactly as the card does.
 */
import type { Env } from '../../config/env';
import type { RmdMode } from '../../contracts';
import {
  LOG_FIELDS, LSM_LOG_FIELDS, RMD_LOG_FIELDS,
  readErpLsmProduction, readErpProduction, readErpRmdProduction, readErpRmsProduction,
} from '../../integrations/erp/cache';
import { savedPlanDays } from '../forms-db/plan.store';
import { logSheetReport } from '../hsm/erp-kpis.service';
import { hsmRolling } from '../hsm/rolling.service';
import { lsmProduction } from '../lsm/production.service';
import { lsmPowerReport, powerReport, rmdPowerReport, rmsPowerReport } from '../power/power.service';
import { rmdProduction } from '../rmd/production.service';
import { rmdCosting } from '../rmd/costing.service';
import type { RmdCostColumn, RmdCostingReport } from '../../contracts';
import { rmsProduction } from '../rms/production.service';
import type { ReportMill } from './mills';

export type Rolling = RmdMode;
export const ROLLINGS: Record<Rolling, string> = { all: 'Online + Offline', online: 'Online', offline: 'Offline' };

/* ------------------------------------------------------------------ ERP */

export interface ErpDayRow { date: string; mode: 'online' | 'offline' | null; v: Record<string, number | null> }

const RMS_FIELDS = [
  'productionMt', 'productionPcs', 'inputMt', 'inputPcs', 'castMt', 'deliveryMt', 'primeMt', 'defectiveMt',
  'burningLossMt', 'endCutMt', 'missRollMt', 'coldMt', 'rejectMt', 'runningHrs', 'rollingInDeliveryPct', 'rollingInCastingPct',
] as const;

/** The ERP log sheet's fields per mill, as the cache carries them. */
export const ERP_FIELDS: Record<ReportMill, readonly string[]> = {
  hsm: LOG_FIELDS, rmd: RMD_LOG_FIELDS, lsm: LSM_LOG_FIELDS, rms: RMS_FIELDS,
};

/** The mill's log sheet entries (one per ERP voucher), or null before the first sync. */
export function erpRows(env: Env, mill: ReportMill): { rows: ErpDayRow[]; syncedAt: string } | null {
  switch (mill) {
    case 'rmd': { const c = readErpRmdProduction(env); return c && { syncedAt: c.syncedAt, rows: c.rows.map((r) => ({ date: r.date, mode: r.mode ?? null, v: r.v })) }; }
    case 'hsm': { const c = readErpProduction(env); return c && { syncedAt: c.syncedAt, rows: c.rows.map((r) => ({ date: r.date, mode: r.mode ?? null, v: { PRODUCTION_MT: r.mt, ...(r.v ?? {}) } })) }; }
    case 'lsm': { const c = readErpLsmProduction(env); return c && { syncedAt: c.syncedAt, rows: c.rows.map((r) => ({ date: r.date, mode: null, v: r.v })) }; }
    case 'rms': {
      const c = readErpRmsProduction(env);
      return c && {
        syncedAt: c.syncedAt,
        rows: c.rows.map((r) => ({ date: r.date, mode: null, v: Object.fromEntries(RMS_FIELDS.map((k) => [k, typeof r[k] === 'number' ? r[k] as number : null])) })),
      };
    }
  }
}

/** A percentage, a rate or a per-tonne figure: averaged, never added. */
export const erpIsLevel = (field: string) => /PERCENT|PERCENATGE|PRCNT|PCT|EFFICIENCY|AVAILABILITY|PERFORMANCE|KGMT|RATE|Pct$|PerMt$/i.test(field);

/**
 * One figure per plant date in [from, to] (both inclusive): a quantity summed over the day's entries, a level
 * averaged. Dates with no entry are absent, so an average is over the days the plant filed.
 */
export function erpDaily(rows: ErpDayRow[], field: string, from: string, to: string, rolling: Rolling): number[] {
  const level = erpIsLevel(field);
  const byDay = new Map<string, number[]>();
  for (const r of rows) {
    if (r.date < from || r.date > to) continue;
    if (rolling !== 'all' && r.mode !== rolling) continue;
    const v = r.v[field];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    byDay.set(r.date, [...(byDay.get(r.date) ?? []), v]);
  }
  return [...byDay.keys()].sort().map((d) => {
    const vs = byDay.get(d)!;
    const s = vs.reduce((a, b) => a + b, 0);
    return level ? s / vs.length : s;
  });
}

/* ------------------------------------------------------------------ KPIs */

type Totals = Record<string, unknown>;
export interface KpiReport {
  key: string;
  label: string;
  rollings: Rolling[];
  run: (env: Env, from: string, to: string, rolling: Rolling) => Promise<Totals | null>;
  /** A figure's name and unit when the report's own field names do not read well. */
  fieldLabel?: (field: string) => string;
  fieldUnit?: (field: string) => string;
}

/**
 * The RMD costing table (the plant's Conversion Cost Sheet, rmd/costing.service) as figures: per column (online,
 * offline, all) billet and finish MT, the Conversion cost, and per row what the table shows — "mt" is its Mt column
 * (a loss's MT, power's kWh/MT, the month's ₹ for the rest), "pct" a loss's %, "rsPerMt" its Cost/Mt.
 */
export function costingTotals(r: RmdCostingReport): Totals {
  const out: Totals = {};
  for (const [col, c] of Object.entries(r.columns) as [string, RmdCostColumn][]) {
    out[`${col}_billetMt`] = c.billetMt;
    out[`${col}_productionMt`] = c.productionMt;
    out[`${col}_conversionPerMt`] = c.totals.conversionPerMt;
    for (const l of c.lines) {
      out[`${col}_${l.key}_mt`] = l.group === 'loss' ? l.qty : l.group === 'power' ? l.kwhPerMt ?? null : l.rs;
      if (l.group === 'loss') out[`${col}_${l.key}_pct`] = l.pct ?? null;
      out[`${col}_${l.key}_rsPerMt`] = l.rsPerMt;
      if (l.key === 'coal') out[`${col}_coal_kgPerMt`] = l.kgPerMt ?? null;
    }
  }
  return out;
}
const COST_METRIC: Record<string, string> = { mt: 'Mt column', pct: '%', rsPerMt: 'Cost/Mt', kgPerMt: 'kg/MT', billetMt: 'Billet consumption (MT)', productionMt: 'Finish production (MT)', conversionPerMt: 'Conversion cost (₹/MT)' };
const costingLabel = (f: string) => {
  const [col, a, b] = f.split('_');
  const roll = ROLLINGS[col as Rolling] ?? col;
  return b ? `${roll} · ${kpiLabel(a)} · ${COST_METRIC[b] ?? b}` : `${roll} · ${COST_METRIC[a] ?? kpiLabel(a)}`;
};
const costingUnit = (f: string) => (/_pct$/.test(f) ? '%' : /rsPerMt$|conversionPerMt$/.test(f) ? '₹/MT' : /kgPerMt$/.test(f) ? 'kg/MT' : /Mt$/.test(f) ? 'MT' : '');

const ALL: Rolling[] = ['all'];
const SPLIT: Rolling[] = ['all', 'online', 'offline'];

export const KPI_REPORTS: Record<ReportMill, KpiReport[]> = {
  rmd: [
    {
      key: 'production', label: 'Production & yield', rollings: SPLIT,
      run: async (env, from, to, rolling) => {
        // Plant efficiency needs the plan, as the RMD route gives it (rmd.routes.ts /production).
        const saved = await savedPlanDays(env, 'rmd', from, to, rolling).catch(() => new Map());
        const plan = new Map([...saved].map(([d, s]) => [d, s.dayMt + s.nightMt]));
        return rmdProduction(env, from, to, 'day', rolling, plan).totals as unknown as Totals;
      },
    },
    { key: 'power', label: 'Power', rollings: SPLIT, run: async (env, from, to, rolling) => (await rmdPowerReport(env, from, to, Date.now(), rolling)).totals as unknown as Totals },
    { key: 'costing', label: 'Conversion cost', rollings: ALL, run: async (env, from, to) => costingTotals(await rmdCosting(env, from, to)), fieldLabel: costingLabel, fieldUnit: costingUnit },
  ],
  hsm: [
    { key: 'logsheet', label: 'Production & yield', rollings: SPLIT, run: async (env, from, to, rolling) => logSheetReport(env, from, to, 'day', rolling).totals as unknown as Totals },
    { key: 'rolling', label: 'Rolling & cast', rollings: SPLIT, run: async (env, from, to, rolling) => hsmRolling(env, from, to, 'day', rolling).totals as unknown as Totals },
    { key: 'power', label: 'Power', rollings: ALL, run: async (env, from, to) => (await powerReport(env, from, to)).totals as unknown as Totals },
  ],
  lsm: [
    { key: 'production', label: 'Production & yield', rollings: ALL, run: async (env, from, to) => lsmProduction(env, from, to, 'day').totals as unknown as Totals },
    { key: 'power', label: 'Power', rollings: ALL, run: async (env, from, to) => (await lsmPowerReport(env, from, to)).totals as unknown as Totals },
  ],
  rms: [
    { key: 'production', label: 'Production & yield', rollings: ALL, run: async (env, from, to) => rmsProduction(env, from, to, 'day').totals as unknown as Totals },
    { key: 'power', label: 'Power', rollings: ALL, run: async (env, from, to) => (await rmsPowerReport(env, from, to)).totals as unknown as Totals },
  ],
};

/** Bookkeeping in a report's totals, not a figure for a cell. */
const NOT_KPI = new Set(['from', 'to', 'key', 'label', 'fromDate', 'toDate', 'days', 'entryDays', 'entries', 'erpDays', 'effDays']);

/** The numeric figures of a report's totals, in the order the report gives them. */
export const kpiFields = (totals: Totals): string[] =>
  Object.entries(totals).filter(([k, v]) => !NOT_KPI.has(k) && (v === null || typeof v === 'number')).map(([k]) => k);

const WORD: Record<string, string> = { mt: 'MT', pct: '%', hrs: 'hours', hr: 'hours', kwh: 'kWh', pcs: 'pcs', kg: 'kg', erp: 'ERP', sl: 'SL', ccm: 'CCM', lsm: 'LSM', hsm: 'HSM', per: 'per' };

/** "massYieldPct" → "Mass yield %", "kwhPerMt" → "kWh per MT". */
export function kpiLabel(field: string): string {
  const words = field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(' ');
  return words.map((w, i) => WORD[w] ?? (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

export function kpiUnit(field: string): string {
  if (/PerMt$/i.test(field)) return /kwh/i.test(field) ? 'kWh/MT' : /kg/i.test(field) ? 'kg/MT' : '/MT';
  if (/Pct$/.test(field)) return '%';
  if (/Mt$/.test(field)) return 'MT';
  if (/Hrs$/.test(field)) return 'h';
  if (/[Kk]wh$/.test(field)) return 'kWh';
  if (/Pcs$/.test(field)) return 'pcs';
  return '';
}

export function erpUnit(field: string): string {
  if (/_MT\d?$|Mt$|_QTY$/i.test(field)) return 'MT';
  if (/PCS$|Pcs$/.test(field)) return 'pcs';
  if (/HRS$|Hrs$|HOURS$/.test(field)) return 'h';
  if (/KWH|POWER_CONSUMPTION/i.test(field)) return 'kWh';
  if (/KGMT/i.test(field)) return 'kg/MT';
  if (/MTHRS/i.test(field)) return 'MT/h';
  if (erpIsLevel(field)) return '%';
  return '';
}
