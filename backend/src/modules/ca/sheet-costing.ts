/**
 * The costing sheets of LSM and RMS (the user, 12 Dec 2026) share one shape: the billet and its losses (ERP MT × the
 * typed ₹/MT), power (the mill's power form kWh × ₹/kWh), the month's typed costs (₹ for the month, by the share of
 * days; or ₹ per MT of production), sales commission per MT. Every row's ₹/MT ÷ production, as the sheets.
 *   Conversion cost = every row but the billet (losses + power + the rest) ÷ production — the sheets' Total Expenses −
 *                     the billet rate; Total expenses = the billet ₹ + conversion ₹, ÷ production.
 * A period inside a month: the days' quantities, the month's rates, typed ₹ by the share of the month's days; several
 * months: ₹ and MT added up, ÷ the period's production. Power counts the days the form has an entry; a month with days
 * missing (up to yesterday) is flagged.
 */
import type { Env } from '../../config/env';
import type { SavedCosting, SheetCostingMonth, SheetCostingReport, SheetCostingTotals, SheetCostLine } from '../../contracts';
import { monthsOf } from './ca.service';

const DAY_MS = 86_400_000;
export const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
export const lastOf = (month: string) =>
  `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`;
export const div = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b <= 0 ? null : a / b);
export const sum = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};
export const allSum = (xs: (number | null | undefined)[]) => (xs.some((x) => x == null) ? null : sum(xs));
const rsOf = (rate: number | null, qty: number | null) => (rate == null || qty == null ? null : rate * qty);

/** Row builders for a mill's sheet. */
export const sheetRow = {
  /** The billet or a loss: ERP MT × ₹/MT. */
  material: (key: string, label: string, rate: number | null, qty: number | null): SheetCostLine =>
    ({ key, label, group: 'material', source: 'erp', rate, qty, rs: rsOf(rate, qty), rsPerMt: null }),
  /** Power: the form's kWh × ₹/kWh, over the production it is for. */
  power: (rate: number | null, kwh: number | null, productionMt: number | null): SheetCostLine =>
    ({ key: 'power', label: 'Power', group: 'power', source: 'form', rate, qty: kwh, mt: productionMt, rs: rsOf(rate, kwh), rsPerMt: null }),
  /** ₹ for the month, by the share of its days in the period. */
  lump: (key: string, label: string, rs: number | null, share: number): SheetCostLine =>
    ({ key, label, group: 'other', source: 'typed', rate: null, qty: null, rs: rs == null ? null : rs * share, rsPerMt: null }),
  /** ₹ per MT of production. */
  perMt: (key: string, label: string, rate: number | null, productionMt: number | null): SheetCostLine =>
    ({ key, label, group: 'other', source: 'typed', rate, qty: null, rs: rsOf(rate, productionMt), rsPerMt: null }),
};

/** The per-MT figures (every row ÷ production) and the totals, from a month's or a period's rows. */
export function sheetFinish(lines: SheetCostLine[], costed: boolean): { lines: SheetCostLine[]; totals: SheetCostingTotals } {
  const by = (k: string) => lines.find((l) => l.key === k)!;
  const material = lines.filter((l) => l.group === 'material');
  const losses = material.filter((l) => l.key !== 'production');
  const power = by('power');
  const other = lines.filter((l) => l.group === 'other');
  const productionMt = by('production').qty;
  const billetConsumedMt = productionMt == null ? null : sum(material.map((l) => l.qty));
  const out = lines.map((l) => ({
    ...l,
    rsPerMt: l.key === 'production' ? l.rate : div(l.rs, productionMt),
    ...(l.group === 'material' ? { pct: div(l.qty, billetConsumedMt) == null ? null : div(l.qty, billetConsumedMt)! * 100 } : {}),
    ...(l.group === 'power' ? { kwhPerMt: div(l.qty, l.mt) } : {}),
  }));
  const lossRs = costed ? allSum(losses.map((l) => l.rs)) : null;
  const powerRs = costed ? power.rs : null;
  const otherRs = costed ? allSum(other.map((l) => l.rs)) : null;
  // A period with no power entry at all: the rest still adds up (flagged).
  const conversionRs = lossRs == null || otherRs == null ? null : lossRs + otherRs + (powerRs ?? 0);
  const prodRs = costed ? by('production').rs : null;
  const totalRs = prodRs == null || conversionRs == null ? null : prodRs + conversionRs;
  return {
    lines: out,
    totals: {
      productionMt, billetConsumedMt,
      materialRs: costed ? allSum(material.map((l) => l.rs)) : null,
      lossRs, lossPerMt: div(lossRs, productionMt),
      powerKwh: power.qty, powerKwhPerMt: div(power.qty, productionMt), powerRs, powerPerMt: div(powerRs, productionMt),
      conversionRs, conversionPerMt: div(conversionRs, productionMt),
      totalRs, totalPerMt: div(totalRs, productionMt),
    },
  };
}

/**
 * Rows of several months added up: MT, kWh and ₹. A rate kept when every month has the same; else the ₹ ÷ its quantity
 * (a per-MT row: ÷ production); a month with no costing leaves the row NA.
 */
export function sheetAddLines(months: SheetCostLine[][]): SheetCostLine[] {
  const prod = sum(months.map((m) => m.find((l) => l.key === 'production')?.qty));
  return months[0]!.map((first, idx) => {
    const rows = months.map((m) => m[idx]!);
    const qty = sum(rows.map((r) => r.qty));
    // Power: a month with costing but no entries adds no ₹ (flagged); a month with no costing leaves the row NA.
    const rs = first.group === 'power' ? (rows.some((r) => r.rate == null) ? null : sum(rows.map((r) => r.rs ?? 0))) : allSum(rows.map((r) => r.rs));
    const rates = [...new Set(rows.map((r) => r.rate))];
    const rate = rates.includes(null) ? null : rates.length === 1 ? rates[0]! : first.qty === null ? div(rs, prod) : div(rs, qty);
    return { ...first, qty, rs, rate, rsPerMt: null, ...(first.group === 'power' ? { mt: sum(rows.map((r) => r.mt)) } : {}) };
  });
}

/** The days a power entry is due: the period's, up to yesterday (IST) — today's is filed later. */
export const dueDays = (from: string, to: string, nowMs: number) => {
  const yesterday = new Date(nowMs + 330 * 60_000 - DAY_MS).toISOString().slice(0, 10);
  const end = to < yesterday ? to : yesterday;
  return end < from ? 0 : daysIn(from, end);
};

/** One mill's sheet: how to read its saved month, its quantities for some days, and build its rows. */
export interface SheetMill<I, Q extends { powerDates: string[] }> {
  saved: (env: Env, month: string) => Promise<SavedCosting<keyof I & string>>;
  fields: readonly (keyof I & string)[];
  quantities: (env: Env, from: string, to: string) => Promise<Q>;
  lines: (inputs: I | null, q: Q, share: number) => SheetCostLine[];
}

/** A period's costing, month by month and in total. */
export async function sheetCosting<I, Q extends { powerDates: string[] }>(mill: SheetMill<I, Q>, env: Env, from: string, to: string, nowMs = Date.now()): Promise<SheetCostingReport<I>> {
  const months: SheetCostingMonth<I>[] = await Promise.all(monthsOf(from, to).map(async (month) => {
    const f = from > `${month}-01` ? from : `${month}-01`;
    const t = to < lastOf(month) ? to : lastOf(month);
    const share = daysIn(f, t) / daysIn(`${month}-01`, lastOf(month));
    const [saved, q] = await Promise.all([mill.saved(env, month), mill.quantities(env, f, t)]);
    const inputs = saved.saved && mill.fields.every((k) => saved.values[k] != null) ? (saved.values as unknown as I) : null;
    const powerDays = q.powerDates.filter((d) => d >= f && d <= t).length;
    return { month, from: f, to: t, share, inputs, days: dueDays(f, t, nowMs), powerDays, ...sheetFinish(mill.lines(inputs, q, share), !!inputs) };
  }));
  const missing = months.filter((m) => !m.inputs).map((m) => m.month);
  const period = months.length === 1
    ? { lines: months[0]!.lines, totals: months[0]!.totals }
    : sheetFinish(sheetAddLines(months.map((m) => m.lines)), missing.length === 0);
  return {
    from, to, months, missing,
    powerGaps: months.filter((m) => m.powerDays < m.days).map((m) => ({ month: m.month, days: m.days, powerDays: m.powerDays })),
    ...period,
  };
}
