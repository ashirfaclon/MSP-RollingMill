/**
 * RMD costing — the plant's own conversion cost sheet, as annotated by the plant ("RMD Costing Sheet.xlsx", kept out of
 * git; the user, 9 Dec 2026; first built 7 Dec from "Conversion_Cost_July26.xlsx"). Three columns as the sheet —
 * Online, Offline, Online + Offline — the dashboard's Online / Offline / Both tabs. Row by row, with the sheet's own
 * formulas:
 *   Billet consumption      finish production (Prime + SL) + miss roll + end cut + chip off + burning loss (ERP)
 *   Miss roll, End cut, Chip off, Burning loss, Short length
 *                           ERP log sheet MT (MISROLL_MT, ENDCUT_MT, CHIP_OFF_MT, BLOSS_MT, FINISH_PRODUCT_SLENGTH_MT);
 *                           % = MT ÷ billet consumption × 100; ₹/MT = MT × the row's rate ÷ billet consumption
 *   Power                   kWh/MT from the dashboard (the ERP's TOTAL_POWER_CONSUMPTION ÷ Prime + SL of the rolling,
 *                           as Specific energy) × ₹/kWh
 *   Roll, Store, Branding, Contractor, Loading contractor   typed ₹ for the month, split by production
 *   Salary                  typed ₹, Online only
 *   Coal                    the dashboard's coal (ERP, Offline) MT × ₹ per MT of coal ÷ Offline production — Offline only
 *   PCI, Re-heating furnace typed ₹, Offline only
 *   Sales commission / Bandhan   typed ₹/MT of each rolling's production — its own rate for Online and Offline (the
 *                           user, 9 Dec 2026)
 *   Every other row's ₹/MT ÷ finish production; Conversion cost = the rows' ₹/MT added (the sheet's row 23).
 * Every rate is one figure for both rollings (the user), but sales commission's (one per rolling). The sheet's running hours, sequence gaps, idle hours and
 * delivery rate are not costs: left out (the plant: "remove, not important"). Part of a month: the days' ERP MT, the
 * month's rates, typed ₹ by the share of the month's days; several months: ₹ and MT added up.
 */
import type { Env } from '../../config/env';
import type { RmdCostColumn, RmdCostColumns, RmdCostingInputs, RmdCostingMonth, RmdCostingReport, RmdCostLine } from '../../contracts';
import { RMD_COSTING_FIELDS, savedRmdCosting } from '../forms-db/costing.store';
import { monthsOf } from '../ca/ca.service';
import { rmdErpPowerReport } from '../power/power.service';
import { rmdProduction } from './production.service';

type Rolling = 'online' | 'offline';
/** What the ERP (and the dashboard's figures from it) gives for one rolling over the days. */
export interface RmdCostQuantities {
  productionMt: number | null;
  missRollMt: number | null;
  endCutMt: number | null;
  chipOffMt: number | null;
  burningLossMt: number | null;
  shortLengthMt: number | null;
  /** Power: kWh and the Prime + SL they are for (the days with both) — kWh ÷ MT = the dashboard's kWh/MT. */
  powerKwh: number | null;
  powerMt: number | null;
  /** Coal, MT (Offline entries). */
  coalMt: number | null;
}

const DAY_MS = 86_400_000;
const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
const lastOf = (month: string) =>
  `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`;
const div = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b <= 0 ? null : a / b);
const sum = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};
const allSum = (xs: (number | null | undefined)[]) => (xs.some((x) => x == null) ? null : sum(xs));

const LOSSES = [
  { key: 'missRoll', label: 'Miss roll', qty: 'missRollMt', rate: 'missRollRate' },
  { key: 'endCut', label: 'End cut', qty: 'endCutMt', rate: 'endCutRate' },
  { key: 'chipOff', label: 'Chip off', qty: 'chipOffMt', rate: 'chipOffRate' },
  { key: 'burningLoss', label: 'Burning loss', qty: 'burningLossMt', rate: 'burningLossRate' },
  { key: 'shortLength', label: 'Short length', qty: 'shortLengthMt', rate: 'shortLengthRate' },
] as const;
/** The month's typed ₹ rows: who carries them. */
const LUMPS = [
  { key: 'roll', label: 'Roll consumption', rs: 'rollRs', on: 'split' },
  { key: 'store', label: 'Store consumption', rs: 'storeRs', on: 'split' },
  { key: 'branding', label: 'Branding', rs: 'brandingRs', on: 'split' },
  { key: 'salary', label: 'Salary', rs: 'salaryRs', on: 'online' },
  { key: 'contractor', label: 'Contractor cost', rs: 'contractorRs', on: 'split' },
  { key: 'loading', label: 'Loading contractor cost', rs: 'loadingContractorRs', on: 'split' },
] as const;
const OFFLINE_LUMPS = [
  { key: 'pci', label: 'PCI cost', rs: 'pciRs' },
  { key: 'reheating', label: 'Re-heating furnace', rs: 'reheatingRs' },
] as const;

/** Billet consumption, as the sheet: finish production + miss roll + end cut + chip off + burning loss. */
export const billetOf = (q: RmdCostQuantities) =>
  q.productionMt == null ? null : q.productionMt + (q.missRollMt ?? 0) + (q.endCutMt ?? 0) + (q.chipOffMt ?? 0) + (q.burningLossMt ?? 0);

/** One rolling's rows for a month (or part of one), before the per-MT figures. */
export function rmdCostLines(i: RmdCostingInputs | null, q: Record<Rolling, RmdCostQuantities>, share: number, m: Rolling): RmdCostLine[] {
  const prod = q[m].productionMt;
  const prodShare = div(prod, sum([q.online.productionMt, q.offline.productionMt]));
  const rs = (rate: number | null, qty: number | null) => (rate == null || qty == null ? null : rate * qty);
  const lines: RmdCostLine[] = LOSSES.map((l) => {
    const rate = i ? i[l.rate] : null;
    const qty = q[m][l.qty];
    return { key: l.key, label: l.label, group: 'loss', source: 'erp', rate, qty, rs: rs(rate, qty), rsPerMt: null };
  });
  const pr = i ? i.powerRate : null;
  lines.push({ key: 'power', label: 'Power consumption', group: 'power', source: 'erp', rate: pr, qty: q[m].powerKwh, mt: q[m].powerMt, rs: rs(pr, q[m].powerKwh), rsPerMt: null });
  for (const l of LUMPS) {
    const part = !i ? null : l.on === 'split' ? prodShare : l.on === m ? 1 : 0;
    lines.push({ key: l.key, label: l.label, group: 'other', source: 'typed', rate: null, qty: null, rs: i && part != null ? i[l.rs] * share * part : null, rsPerMt: null });
  }
  // Coal: the ERP's MT × ₹ per MT of coal — Offline only (Online has none).
  const coalMt = m === 'offline' ? q.offline.coalMt ?? 0 : 0;
  const cr = i ? i.coalRate : null;
  // `mt`: the Offline production the coal is for — kg/MT as the dashboard's, also on the combined column.
  lines.push({ key: 'coal', label: 'Coal consumption', group: 'other', source: 'erp', rate: cr, qty: coalMt, mt: m === 'offline' ? q.offline.productionMt : 0, rs: rs(cr, coalMt), rsPerMt: null });
  for (const l of OFFLINE_LUMPS) {
    lines.push({ key: l.key, label: l.label, group: 'other', source: 'typed', rate: null, qty: null, rs: i ? (m === 'offline' ? i[l.rs] * share : 0) : null, rsPerMt: null });
  }
  const sc = i ? (m === 'online' ? i.salesCommissionOnlinePerMt : i.salesCommissionOfflinePerMt) : null;
  lines.push({ key: 'salesCommission', label: 'Sales commission / Bandhan', group: 'other', source: 'typed', rate: sc, qty: null, rs: rs(sc, prod), rsPerMt: null });
  return lines;
}

/**
 * The per-MT figures and the totals of a column: losses ÷ billet consumption, power ÷ the MT its kWh are for (so
 * ₹/MT = kWh/MT × ₹/kWh), the rest ÷ finish production; Conversion cost = the three ₹/MT added, as the sheet.
 */
export function rmdColumn(lines: RmdCostLine[], billetMt: number | null, productionMt: number | null, costed: boolean): RmdCostColumn {
  const out = lines.map((l) => ({
    ...l,
    rsPerMt: div(l.rs, l.group === 'loss' ? billetMt : l.group === 'power' ? l.mt : productionMt),
    ...(l.group === 'loss' ? { pct: div(l.qty, billetMt) == null ? null : div(l.qty, billetMt)! * 100 } : {}),
    ...(l.group === 'power' ? { kwhPerMt: div(l.qty, l.mt) } : {}),
    ...(l.key === 'coal' ? { kgPerMt: div(l.qty == null ? null : l.qty * 1000, l.mt) } : {}),
  }));
  const of = (g: RmdCostLine['group']) => (costed ? allSum(lines.filter((l) => l.group === g).map((l) => l.rs)) : null);
  const lossRs = of('loss'), powerRs = of('power'), otherRs = of('other');
  const powerLine = lines.find((l) => l.group === 'power');
  const powerKwh = powerLine?.qty ?? null;
  const lossPerMt = div(lossRs, billetMt), powerPerMt = div(powerRs, powerLine?.mt), otherPerMt = div(otherRs, productionMt);
  return {
    billetMt, productionMt, lines: out,
    totals: {
      lossRs, lossPerMt,
      powerKwh, powerKwhPerMt: div(powerKwh, powerLine?.mt), powerRs, powerPerMt,
      otherRs, otherPerMt,
      conversionRs: allSum([lossRs, powerRs, otherRs]),
      // A rolling with no power entry has no power ₹/MT: the rest still adds up.
      conversionPerMt: lossPerMt == null || otherPerMt == null ? null : lossPerMt + otherPerMt + (powerPerMt ?? 0),
    },
  };
}

/** Columns added up (Online + Offline, or months): MT, kWh and ₹; a rate is the ₹ ÷ its quantity (one value: kept). */
export function addColumns(cols: RmdCostColumn[], costed: boolean): RmdCostColumn {
  const productionMt = sum(cols.map((c) => c.productionMt));
  const lines = cols[0]!.lines.map((first, idx) => {
    const rows = cols.map((c) => c.lines[idx]!);
    const qty = sum(rows.map((r) => r.qty));
    const rs = allSum(rows.map((r) => r.rs));
    const rates = [...new Set(rows.map((r) => r.rate))];
    const rate = first.rate === null && rates.length === 1 ? null
      : rates.length === 1 ? rates[0]! : first.qty !== null ? div(rs, qty) : div(rs, productionMt);
    return { ...first, qty, rs, rate, rsPerMt: null, ...(first.mt !== undefined ? { mt: sum(rows.map((r) => r.mt)) } : {}) };
  });
  return rmdColumn(lines, sum(cols.map((c) => c.billetMt)), productionMt, costed);
}

function quantities(env: Env, from: string, to: string, m: Rolling): RmdCostQuantities {
  const t = rmdProduction(env, from, to, 'month', m).totals;
  const p = rmdErpPowerReport(env, from, to, m).totals;
  return {
    productionMt: t?.productionMt ?? null,
    missRollMt: t?.missRollMt ?? null, endCutMt: t?.endCutMt ?? null, chipOffMt: t?.chipOffMt ?? null,
    burningLossMt: t?.burningLossMt ?? null, shortLengthMt: t?.shortLengthMt ?? null,
    powerKwh: p.kwh, powerMt: p.productionMt,
    coalMt: t?.coalMt ?? null,
  };
}

/** A month's three columns from its inputs and the two rollings' figures. */
export function rmdColumns(i: RmdCostingInputs | null, q: Record<Rolling, RmdCostQuantities>, share: number): RmdCostColumns {
  const col = (m: Rolling) => rmdColumn(rmdCostLines(i, q, share, m), billetOf(q[m]), q[m].productionMt, !!i);
  const online = col('online'), offline = col('offline');
  return { online, offline, all: addColumns([online, offline], !!i) };
}

export async function rmdCosting(env: Env, from: string, to: string): Promise<RmdCostingReport> {
  const months: RmdCostingMonth[] = await Promise.all(monthsOf(from, to).map(async (month) => {
    const f = from > `${month}-01` ? from : `${month}-01`;
    const t = to < lastOf(month) ? to : lastOf(month);
    const share = daysIn(f, t) / daysIn(`${month}-01`, lastOf(month));
    const saved = await savedRmdCosting(env, month);
    const inputs = saved.saved && RMD_COSTING_FIELDS.every((k) => saved.values[k] != null) ? (saved.values as unknown as RmdCostingInputs) : null;
    const q = { online: quantities(env, f, t, 'online'), offline: quantities(env, f, t, 'offline') };
    return { month, from: f, to: t, share, inputs, columns: rmdColumns(inputs, q, share) };
  }));
  const missing = months.filter((m) => !m.inputs).map((m) => m.month);
  const costed = missing.length === 0;
  const columns: RmdCostColumns = months.length === 1 ? months[0]!.columns : {
    online: addColumns(months.map((m) => m.columns.online), costed),
    offline: addColumns(months.map((m) => m.columns.offline), costed),
    all: addColumns(months.map((m) => m.columns.all), costed),
  };
  return { from, to, months, missing, columns };
}
