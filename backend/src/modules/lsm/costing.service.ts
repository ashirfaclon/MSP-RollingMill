/**
 * LSM costing — the plant's own conversion cost sheet ("EBIDITA & CONVERSION COST NOV LSM.xls", kept out of git; the
 * user, 12 Dec 2026), replacing the CA inputs on LSM as on HSM and RMD. Row by row as the sheet (its CONVERSION COST
 * and ebidita sheets), each a quantity × a rate → ₹, and ₹ per MT of production:
 *   Production (the billet), Burning loss, Short length, End cut, Miss roll, F. end cut
 *                       ERP log sheet (PRODUTION_MT, B_LOSS_MT, SHORTLENGTH_MT, ENDCUT_MT, MISROLL_MT, REJECT_MT — the
 *                       sheet's "F. End Cut": Nov 2026 matched every one of them exactly) × the typed ₹/MT
 *   Power               the Daily Power Consumption Record's kWh × the typed ₹/kWh
 *   Spares & stores, Roll, Salary, Contract worker, Admin / corporate, H.O., Logistic & freight, Aux power (corp),
 *   Local admin expense, Automobile
 *                       typed ₹ for the month
 *   Sales commission    typed ₹/MT × production
 * Every row's ₹/MT ÷ production, as the sheet. Total billet consumed = production + the losses. Conversion cost = every
 * row but the billet (losses + power + the rest), ÷ production — the sheet's Conversion Cost (Total Expenses − the
 * billet rate); Total expenses = the billet ₹ + conversion ₹, ÷ production. The sheet's selling price, EBITDA,
 * depreciation and interest are not on the dashboard (the user chose the conversion cost panel only).
 * A period inside a month: ERP / form quantities for its days, the month's rates, typed ₹ by the share of the month's
 * days; several months: ₹ and MT added up, ÷ the period's production. Power counts the days the form has an entry;
 * a month with days missing is flagged.
 */
import type { Env } from '../../config/env';
import type { LsmCostingInputs, LsmCostingMonth, LsmCostingReport, LsmCostingTotals, LsmCostLine } from '../../contracts';
import { LSM_COSTING_FIELDS, savedLsmCosting } from '../forms-db/costing.store';
import { monthsOf } from '../ca/ca.service';
import { lsmPowerReport } from '../power/power.service';
import { lsmProduction } from './production.service';

/** What the ERP and the power form give for the days. */
export interface LsmCostQuantities {
  productionMt: number | null;
  burningLossMt: number | null;
  shortLengthMt: number | null;
  endCutMt: number | null;
  missRollMt: number | null;
  /** The sheet's F. end cut = the ERP's REJECT_MT. */
  frontEndCutMt: number | null;
  powerKwh: number | null;
  /** Dates with a power entry. */
  powerDates: string[];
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

/** The sheet's rows, in its order. */
const MATERIAL = [
  { key: 'production', label: 'Production (billet)', rate: 'productionRate', qty: 'productionMt' },
  { key: 'burningLoss', label: 'Burning loss', rate: 'burningLossRate', qty: 'burningLossMt' },
  { key: 'shortLength', label: 'Short length', rate: 'shortLengthRate', qty: 'shortLengthMt' },
  { key: 'endCut', label: 'End cut', rate: 'endCutRate', qty: 'endCutMt' },
  { key: 'missRoll', label: 'Miss roll', rate: 'missRollRate', qty: 'missRollMt' },
  { key: 'frontEndCut', label: 'F. end cut', rate: 'frontEndCutRate', qty: 'frontEndCutMt' },
] as const;
const LUMPS = [
  { key: 'spares', label: 'Spares & stores', rs: 'sparesRs' },
  { key: 'roll', label: 'Roll', rs: 'rollRs' },
  { key: 'salary', label: 'Salary to employees', rs: 'salaryRs' },
  { key: 'contract', label: 'Contract workers', rs: 'contractRs' },
  { key: 'admin', label: 'Admin / corporate', rs: 'adminRs' },
  { key: 'headOffice', label: 'H.O.', rs: 'headOfficeRs' },
  { key: 'logistics', label: 'Logistic & freight', rs: 'logisticsRs' },
  { key: 'auxPower', label: 'Aux power (corp)', rs: 'auxPowerRs' },
  { key: 'localAdmin', label: 'Local admin expense', rs: 'localAdminRs' },
  { key: 'automobile', label: 'Automobile', rs: 'automobileRs' },
] as const;

/** One month's (or part month's) rows, before the per-MT figures. */
export function lsmCostLines(i: LsmCostingInputs | null, q: LsmCostQuantities, share: number): LsmCostLine[] {
  const rs = (rate: number | null, qty: number | null) => (rate == null || qty == null ? null : rate * qty);
  const lines: LsmCostLine[] = MATERIAL.map((m) => {
    const rate = i ? i[m.rate] : null;
    const qty = q[m.qty];
    return { key: m.key, label: m.label, group: 'material', source: 'erp', rate, qty, rs: rs(rate, qty), rsPerMt: null };
  });
  const pr = i ? i.powerRate : null;
  lines.push({ key: 'power', label: 'Power', group: 'power', source: 'form', rate: pr, qty: q.powerKwh, mt: q.productionMt, rs: rs(pr, q.powerKwh), rsPerMt: null });
  for (const l of LUMPS) {
    lines.push({ key: l.key, label: l.label, group: 'other', source: 'typed', rate: null, qty: null, rs: i ? i[l.rs] * share : null, rsPerMt: null });
  }
  const sc = i ? i.salesCommissionPerMt : null;
  lines.push({ key: 'salesCommission', label: 'Sales commission', group: 'other', source: 'typed', rate: sc, qty: null, rs: rs(sc, q.productionMt), rsPerMt: null });
  return lines;
}

/** The per-MT figures (every row ÷ production, as the sheet) and the totals, from a month's or a period's rows. */
export function lsmFinish(lines: LsmCostLine[], costed: boolean): { lines: LsmCostLine[]; totals: LsmCostingTotals } {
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

/** Rows of several months added up: MT, kWh and ₹; a rate is the ₹ ÷ its quantity (one value: kept). */
export function lsmAddLines(months: LsmCostLine[][]): LsmCostLine[] {
  return months[0]!.map((first, idx) => {
    const rows = months.map((m) => m[idx]!);
    const qty = sum(rows.map((r) => r.qty));
    // Power: a month with costing but no entries adds no ₹ (flagged); a month with no costing leaves the row NA, as every row.
    const rs = first.group === 'power' ? (rows.some((r) => r.rate == null) ? null : sum(rows.map((r) => r.rs ?? 0))) : allSum(rows.map((r) => r.rs));
    const rates = [...new Set(rows.map((r) => r.rate))];
    const prod = sum(months.map((m) => m.find((l) => l.key === 'production')?.qty));
    const rate = rates.includes(null) ? null
      : rates.length === 1 ? rates[0]! : first.key === 'salesCommission' ? div(rs, prod) : div(rs, qty);
    return { ...first, qty, rs, rate, rsPerMt: null, ...(first.group === 'power' ? { mt: sum(rows.map((r) => r.mt)) } : {}) };
  });
}

async function quantities(env: Env, from: string, to: string): Promise<LsmCostQuantities> {
  const t = lsmProduction(env, from, to, 'month').totals;
  const p = await lsmPowerReport(env, from, to);
  return {
    productionMt: t?.productionMt ?? null,
    burningLossMt: t?.burningLossMt ?? null, shortLengthMt: t?.shortLengthMt ?? null,
    endCutMt: t?.endCutMt ?? null, missRollMt: t?.missRollMt ?? null, frontEndCutMt: t?.rejectMt ?? null,
    powerKwh: p.totals.kwh, powerDates: p.days.filter((d) => d.kwh != null).map((d) => d.date),
  };
}

/** The days a power entry is due: the period's, up to yesterday (IST) — today's is filed later. */
const dueDays = (from: string, to: string, nowMs: number) => {
  const yesterday = new Date(nowMs + 330 * 60_000 - DAY_MS).toISOString().slice(0, 10);
  const end = to < yesterday ? to : yesterday;
  return end < from ? 0 : daysIn(from, end);
};

export async function lsmCosting(env: Env, from: string, to: string, nowMs = Date.now()): Promise<LsmCostingReport> {
  const months: LsmCostingMonth[] = await Promise.all(monthsOf(from, to).map(async (month) => {
    const f = from > `${month}-01` ? from : `${month}-01`;
    const t = to < lastOf(month) ? to : lastOf(month);
    const share = daysIn(f, t) / daysIn(`${month}-01`, lastOf(month));
    const [saved, q] = await Promise.all([savedLsmCosting(env, month), quantities(env, f, t)]);
    const inputs = saved.saved && LSM_COSTING_FIELDS.every((k) => saved.values[k] != null) ? (saved.values as unknown as LsmCostingInputs) : null;
    const due = dueDays(f, t, nowMs);
    const powerDays = q.powerDates.filter((d) => d >= f && d <= t).length;
    return { month, from: f, to: t, share, inputs, days: due, powerDays, ...lsmFinish(lsmCostLines(inputs, q, share), !!inputs) };
  }));
  const missing = months.filter((m) => !m.inputs).map((m) => m.month);
  const period = months.length === 1
    ? { lines: months[0]!.lines, totals: months[0]!.totals }
    : lsmFinish(lsmAddLines(months.map((m) => m.lines)), missing.length === 0);
  return {
    from, to, months, missing,
    powerGaps: months.filter((m) => m.powerDays < m.days).map((m) => ({ month: m.month, days: m.days, powerDays: m.powerDays })),
    ...period,
  };
}
