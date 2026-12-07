/**
 * RMD costing — the plant's own conversion cost sheet ("Conversion_Cost_July26.xlsx", kept out of git; the user,
 * 7 Dec 2026), replacing the CA inputs on RMD. Three columns as the sheet — Online, Offline, Online + Offline — the
 * dashboard's Online / Offline / Both tabs. Every row is ₹ per MT of finish production (Prime + SL); the Conversion
 * cost is all of them added (the sheet's row 23). Agreed with the user (all "yes"):
 *   Miss roll, End cut, Chip off, Burning loss, Short length   ERP log sheet MT (MISROLL_MT, ENDCUT_MT, CHIP_OFF_MT,
 *       BLOSS_MT, FINISH_PRODUCT_SLENGTH_MT) of the rolling × a typed rate (scrap rate for the first three — the
 *       sheet's figures work out to one rate; burning loss; short length), per rolling; % = MT ÷ billet consumption
 *       (INPUT_MT) × 100 — the sheet's note asks for the % and formula
 *   Power                       typed kWh/MT per rolling (the meters can't tell Online from Offline) × typed ₹/kWh
 *   Roll, Store, Branding, Contractor, Loading contractor   typed ₹ for the month, split by production, as the sheet
 *   Salary                      typed ₹, Online only (as the sheet)
 *   Coal, PCI, Re-heating furnace   typed ₹, Offline only (as the sheet)
 *   Sales commission / Bandhan  typed ₹/MT on all production (the sheet left it off Online — a slip, the user)
 * Rows 6–11 (running hours, sequence gaps, idle hours, delivery rate) are not costs: left out. ERP quantities as
 * filed (July 2026: production exact, a few losses 1–2 MT and short length off the sheet's). Part of a month: the
 * days' ERP MT, the month's rates, typed ₹ by the share of the month's days; several months: ₹ and MT added up.
 */
import type { Env } from '../../config/env';
import type { RmdCostColumn, RmdCostColumns, RmdCostingInputs, RmdCostingMonth, RmdCostingReport, RmdCostLine } from '../../contracts';
import { RMD_COSTING_FIELDS, savedRmdCosting } from '../forms-db/costing.store';
import { monthsOf } from '../ca/ca.service';
import { rmdProduction } from './production.service';

type Rolling = 'online' | 'offline';
/** What the ERP gives for one rolling over the days. */
export interface RmdCostQuantities {
  billetMt: number | null;
  productionMt: number | null;
  missRollMt: number | null;
  endCutMt: number | null;
  chipOffMt: number | null;
  burningLossMt: number | null;
  shortLengthMt: number | null;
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
  { key: 'missRoll', label: 'Miss roll', qty: 'missRollMt', rate: 'scrap' },
  { key: 'endCut', label: 'End cut', qty: 'endCutMt', rate: 'scrap' },
  { key: 'chipOff', label: 'Chip off', qty: 'chipOffMt', rate: 'scrap' },
  { key: 'burningLoss', label: 'Burning loss', qty: 'burningLossMt', rate: 'burningLoss' },
  { key: 'shortLength', label: 'Short length', qty: 'shortLengthMt', rate: 'shortLength' },
] as const;
/** The month's ₹ rows: who carries them. */
const LUMPS = [
  { key: 'roll', label: 'Roll consumption', rs: 'rollRs', on: 'split' },
  { key: 'store', label: 'Store consumption', rs: 'storeRs', on: 'split' },
  { key: 'branding', label: 'Branding', rs: 'brandingRs', on: 'split' },
  { key: 'salary', label: 'Salary', rs: 'salaryRs', on: 'online' },
  { key: 'contractor', label: 'Contractor cost', rs: 'contractorRs', on: 'split' },
  { key: 'loading', label: 'Loading contractor cost', rs: 'loadingContractorRs', on: 'split' },
  { key: 'coal', label: 'Coal consumption', rs: 'coalRs', on: 'offline' },
  { key: 'pci', label: 'PCI cost', rs: 'pciRs', on: 'offline' },
  { key: 'reheating', label: 'Re-heating furnace', rs: 'reheatingRs', on: 'offline' },
] as const;

const rateOf = (i: RmdCostingInputs, r: (typeof LOSSES)[number]['rate'], m: Rolling) => {
  const suffix = m === 'online' ? 'Online' : 'Offline';
  return i[`${r === 'scrap' ? 'scrapRate' : r === 'burningLoss' ? 'burningLossRate' : 'shortLengthRate'}${suffix}` as keyof RmdCostingInputs];
};

/** One rolling's rows for a month (or part of one), before the per-MT figures. */
export function rmdCostLines(i: RmdCostingInputs | null, q: Record<Rolling, RmdCostQuantities>, share: number, m: Rolling): RmdCostLine[] {
  const prod = q[m].productionMt;
  const prodShare = div(prod, sum([q.online.productionMt, q.offline.productionMt]));
  const rs = (rate: number | null, qty: number | null) => (rate == null || qty == null ? null : rate * qty);
  const lines: RmdCostLine[] = LOSSES.map((l) => {
    const rate = i ? rateOf(i, l.rate, m) : null;
    const qty = q[m][l.qty];
    return { key: l.key, label: l.label, group: 'loss', source: 'erp', rate, qty, rs: rs(rate, qty), rsPerMt: null };
  });
  const kwh = i && prod != null ? (m === 'online' ? i.kwhPerMtOnline : i.kwhPerMtOffline) * prod : null;
  lines.push({ key: 'power', label: 'Power consumption', group: 'power', source: 'typed', rate: i ? i.powerRate : null, qty: kwh, rs: rs(i ? i.powerRate : null, kwh), rsPerMt: null });
  for (const l of LUMPS) {
    const part = !i ? null : l.on === 'split' ? (prodShare == null ? null : prodShare) : l.on === m ? 1 : 0;
    lines.push({ key: l.key, label: l.label, group: 'other', source: 'typed', rate: null, qty: null, rs: i && part != null ? i[l.rs] * share * part : null, rsPerMt: null });
  }
  const sc = i ? i.salesCommissionPerMt : null;
  lines.push({ key: 'salesCommission', label: 'Sales commission / Bandhan', group: 'other', source: 'typed', rate: sc, qty: null, rs: rs(sc, prod), rsPerMt: null });
  return lines;
}

/** The per-MT figures and the totals of a column. */
export function rmdColumn(lines: RmdCostLine[], billetMt: number | null, productionMt: number | null, costed: boolean): RmdCostColumn {
  const out = lines.map((l) => ({
    ...l,
    rsPerMt: div(l.rs, productionMt),
    ...(l.group === 'loss' ? { pct: div(l.qty, billetMt) == null ? null : div(l.qty, billetMt)! * 100 } : {}),
    ...(l.group === 'power' ? { kwhPerMt: div(l.qty, productionMt) } : {}),
  }));
  const of = (g: RmdCostLine['group']) => (costed ? allSum(lines.filter((l) => l.group === g).map((l) => l.rs)) : null);
  const lossRs = of('loss'), powerRs = of('power'), otherRs = of('other');
  const conversionRs = allSum([lossRs, powerRs, otherRs]);
  const powerKwh = sum(lines.filter((l) => l.group === 'power').map((l) => l.qty));
  return {
    billetMt, productionMt, lines: out,
    totals: {
      lossRs, lossPerMt: div(lossRs, productionMt),
      powerKwh, powerKwhPerMt: div(powerKwh, productionMt), powerRs, powerPerMt: div(powerRs, productionMt),
      otherRs, otherPerMt: div(otherRs, productionMt),
      conversionRs, conversionPerMt: div(conversionRs, productionMt),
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
      : rates.length === 1 ? rates[0]! : first.group === 'loss' || first.group === 'power' ? div(rs, qty) : div(rs, productionMt);
    return { ...first, qty, rs, rate, rsPerMt: null };
  });
  return rmdColumn(lines, sum(cols.map((c) => c.billetMt)), productionMt, costed);
}

function quantities(env: Env, from: string, to: string, m: Rolling): RmdCostQuantities {
  const t = rmdProduction(env, from, to, 'month', m).totals;
  return {
    billetMt: t?.billetInputMt ?? null, productionMt: t?.productionMt ?? null,
    missRollMt: t?.missRollMt ?? null, endCutMt: t?.endCutMt ?? null, chipOffMt: t?.chipOffMt ?? null,
    burningLossMt: t?.burningLossMt ?? null, shortLengthMt: t?.shortLengthMt ?? null,
  };
}

/** A month's three columns from its inputs and the two rollings' ERP figures. */
export function rmdColumns(i: RmdCostingInputs | null, q: Record<Rolling, RmdCostQuantities>, share: number): RmdCostColumns {
  const col = (m: Rolling) => rmdColumn(rmdCostLines(i, q, share, m), q[m].billetMt, q[m].productionMt, !!i);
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
