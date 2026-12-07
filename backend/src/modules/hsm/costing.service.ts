/**
 * HSM costing — the plant's own conversion cost sheet ("2026 Costing - SEP26.xlsx", docs/; the user, 7 Dec 2026),
 * replacing the CA inputs on HSM. Row by row as the sheet, each a quantity × a rate → ₹ and ₹ per MT of production:
 *   Production, Burning loss, Miss roll, End cut, Reject   ERP log sheet (PRODUCTION_MT, BLOSS_MT, MISSROLL_MT,
 *                                                         ENDCUT_MT, REJECT_MT) — Sep 2026 matched the sheet exactly
 *   Side trimming                                         typed (not in the ERP)
 *   Reheating cold billet / hot billet, Power (mill)      Billet Heater Performance & Mill Power form: MT and kWh;
 *                                                         ₹ = kWh × the power rate
 *   Spares & stores, Roll, Salary, Contract workers       typed ₹ for the month
 *   Recoiler                                              typed MT recoiled × typed rate
 *   Capex (recoiler units)                                typed ₹ — shown, not in the totals (as the sheet)
 * Agreed with the user: Conversion cost = the sheet's Total variable cost (losses + power + the rest, ÷ production);
 * the sheet's three slips fixed — side trimming % ÷ total billet consumed (the sheet ÷ 2800), reject's ₹ in the ₹
 * total (the sheet's F11 stops at F9), recoiler ₹/MT ÷ production (the sheet ÷ MT recoiled). "Power online
 * rolling" (empty in the sheet) left out. A period inside a month: ERP / form quantities for its days; the month's
 * rates; typed MT and ₹ by the share of the month's days. Across months: ₹ and MT added up, ÷ the period's
 * production (power per MT: ÷ the form's mill power MT, the tonnes its kWh are for). A month without power entries: its
 * power rows "not filled", the totals without power. The whole
 * mill on every tab (Online / Offline / Both).
 */
import type { Env } from '../../config/env';
import type { HsmCostingInputs, HsmCostingMonth, HsmCostingReport, HsmCostingTotals, HsmCostLine } from '../../contracts';
import { savedHsmCosting, COSTING_FIELDS } from '../forms-db/costing.store';
import { logSheetReport } from './erp-kpis.service';
import { hsmHeaterPower } from './heater-power.service';
import { monthsOf } from '../ca/ca.service';

/** What the ERP and the power form give for the days. */
export interface CostingQuantities {
  productionMt: number | null;
  burningLossMt: number | null;
  missRollMt: number | null;
  endCutMt: number | null;
  rejectMt: number | null;
  power: Record<'cold' | 'hot' | 'mill', { mt: number | null; kwh: number | null }>;
  powerDays: number;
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
  { key: 'production', label: 'Production', rate: 'productionRate', qty: 'productionMt' },
  { key: 'burningLoss', label: 'Burning loss', rate: 'burningLossRate', qty: 'burningLossMt' },
  { key: 'missRoll', label: 'Miss roll', rate: 'missRollRate', qty: 'missRollMt' },
  { key: 'sideTrimming', label: 'Side trimming', rate: 'sideTrimmingRate', qty: null },
  { key: 'endCut', label: 'End cut', rate: 'endCutRate', qty: 'endCutMt' },
  { key: 'reject', label: 'Reject', rate: 'rejectRate', qty: 'rejectMt' },
] as const;
const POWER = [
  { key: 'cold', label: 'Reheating (cold billet)' },
  { key: 'hot', label: 'Reheating (hot billet)' },
  { key: 'mill', label: 'Power (mill)' },
] as const;
const LUMPS = [
  { key: 'spares', label: 'Spares & stores', rs: 'sparesRs' },
  { key: 'roll', label: 'Roll', rs: 'rollRs' },
  { key: 'salary', label: 'Salary to employees', rs: 'salaryRs' },
  { key: 'contract', label: 'Contract workers', rs: 'contractRs' },
] as const;

/** One month's (or part month's) rows, before the per-MT figures. */
export function costLines(i: HsmCostingInputs | null, q: CostingQuantities, share: number): HsmCostLine[] {
  const rs = (rate: number | null, qty: number | null) => (rate == null || qty == null ? null : rate * qty);
  const lines: HsmCostLine[] = MATERIAL.map((m) => {
    const qty = m.qty ? q[m.qty] : i ? i.sideTrimmingMt * share : null;
    const rate = i ? i[m.rate] : null;
    return { key: m.key, label: m.label, group: 'material', source: m.qty ? 'erp' : 'typed', rate, qty, rs: rs(rate, qty), rsPerMt: null };
  });
  for (const p of POWER) {
    const { mt, kwh } = q.power[p.key];
    const rate = i ? i.powerRate : null;
    lines.push({ key: p.key, label: p.label, group: 'power', source: 'form', rate, qty: kwh, mt, rs: rs(rate, kwh), rsPerMt: null });
  }
  for (const l of LUMPS) {
    lines.push({ key: l.key, label: l.label, group: 'other', source: 'typed', rate: null, qty: null, rs: i ? i[l.rs] * share : null, rsPerMt: null });
  }
  const recoiled = i ? i.recoilerMt * share : null;
  lines.push({ key: 'recoiler', label: 'Recoiler', group: 'other', source: 'typed', rate: i ? i.recoilerRate : null, qty: recoiled, rs: rs(i ? i.recoilerRate : null, recoiled), rsPerMt: null });
  lines.push({ key: 'capex', label: 'Capex (recoiler units)', group: 'other', source: 'typed', rate: null, qty: null, rs: i ? i.capexRs * share : null, rsPerMt: null });
  return lines;
}

/**
 * The per-MT figures and the totals, from the rows (a month's or a period's). Power per MT is over the mill power
 * MT of the power form — the tonnes its kWh are for (the sheet's C16 = production), so days or months without a
 * power entry don't thin it out; the conversion cost is the rest ÷ production plus that power per MT.
 */
export function finish(lines: HsmCostLine[], costed: boolean): { lines: HsmCostLine[]; totals: HsmCostingTotals } {
  const by = (k: string) => lines.find((l) => l.key === k)!;
  const material = lines.filter((l) => l.group === 'material');
  const power = lines.filter((l) => l.group === 'power');
  const running = lines.filter((l) => l.group === 'other' && l.key !== 'capex');
  const productionMt = by('production').qty;
  const millMt = by('mill').mt;
  const powerBase = millMt != null && millMt > 0 ? millMt : productionMt;
  const billetConsumedMt = productionMt == null ? null : sum(material.map((l) => l.qty));
  const out = lines.map((l) => ({
    ...l,
    rsPerMt: l.key === 'production' ? l.rate : div(l.rs, l.group === 'power' ? powerBase : productionMt),
    ...(l.group === 'material' ? { pct: div(l.qty, billetConsumedMt) == null ? null : div(l.qty, billetConsumedMt)! * 100 } : {}),
    ...(l.group === 'power' ? { kwhPerMt: div(l.qty, l.mt) } : {}),
  }));
  const powerKwh = sum(power.map((l) => l.qty));
  const powerRs = costed ? sum(power.map((l) => l.rs)) : null;
  const losses = material.filter((l) => l.key !== 'production');
  const restRs = costed ? allSum([...losses, ...running].map((l) => l.rs)) : null;
  const variableRs = restRs == null ? null : restRs + (powerRs ?? 0);
  const powerPerMt = div(powerRs, powerBase);
  const restPerMt = div(restRs, productionMt);
  const conversionPerMt = restPerMt == null ? null : restPerMt + (powerPerMt ?? 0);
  const prodRs = costed ? by('production').rs : null;
  const totalRs = prodRs == null || variableRs == null ? null : prodRs + variableRs;
  const prodPerMt = costed ? by('production').rate : null;
  const capexRs = costed ? by('capex').rs : null;
  return {
    lines: out,
    totals: {
      productionMt, billetConsumedMt,
      materialRs: costed ? allSum(material.map((l) => l.rs)) : null,
      powerKwh, powerKwhPerMt: div(powerKwh, powerBase), powerRs, powerPerMt,
      variableRs, conversionPerMt,
      totalRs, totalPerMt: prodPerMt == null || conversionPerMt == null || totalRs == null ? null : prodPerMt + conversionPerMt,
      capexRs, capexPerMt: div(capexRs, productionMt),
    },
  };
}

/** Rows of several months added up: MT, kWh and ₹; a rate is the ₹ ÷ quantity (one month: its own). */
export function addLines(months: HsmCostLine[][]): HsmCostLine[] {
  return months[0]!.map((first, idx) => {
    const rows = months.map((m) => m[idx]!);
    const qty = sum(rows.map((r) => r.qty));
    // Power: a month without entries is left out (flagged); any other row needs every month.
    const rs = first.group === 'power' ? sum(rows.map((r) => r.rs)) : allSum(rows.map((r) => r.rs));
    const rates = [...new Set(rows.map((r) => r.rate))];
    const rate = first.rate === null && rates.length === 1 ? null
      : rates.length === 1 ? rates[0]! : div(rs, qty);
    return {
      ...first, qty, rs, rate, rsPerMt: null,
      ...(first.group === 'power' ? { mt: sum(rows.map((r) => r.mt)) } : {}),
    };
  });
}

async function quantities(env: Env, from: string, to: string): Promise<CostingQuantities> {
  const erp = logSheetReport(env, from, to, 'month', 'all').totals;
  const heat = (await hsmHeaterPower(env, from, to, 'month')).totals;
  const has = (x: number | null | undefined) => (x == null ? null : x);
  return {
    productionMt: has(erp?.productionMt), burningLossMt: has(erp?.burningLossMt), missRollMt: has(erp?.missRollMt),
    endCutMt: has(erp?.endCutMt), rejectMt: has(erp?.rejectMt),
    power: {
      cold: { mt: heat.coldBilletMt, kwh: heat.coldBilletKwh },
      hot: { mt: heat.hotBilletMt, kwh: heat.hotBilletKwh },
      mill: { mt: heat.millPowerMt, kwh: heat.millPowerKwh },
    },
    powerDays: heat.entryDays,
  };
}

export async function hsmCosting(env: Env, from: string, to: string): Promise<HsmCostingReport> {
  const months: HsmCostingMonth[] = await Promise.all(monthsOf(from, to).map(async (month) => {
    const f = from > `${month}-01` ? from : `${month}-01`;
    const t = to < lastOf(month) ? to : lastOf(month);
    const share = daysIn(f, t) / daysIn(`${month}-01`, lastOf(month));
    const [saved, q] = await Promise.all([savedHsmCosting(env, month), quantities(env, f, t)]);
    const inputs = saved.saved && COSTING_FIELDS.every((k) => saved.values[k] != null)
      ? (saved.values as unknown as HsmCostingInputs) : null;
    const done = finish(costLines(inputs, q, share), !!inputs);
    return { month, from: f, to: t, share, inputs, powerDays: q.powerDays, ...done };
  }));
  const missing = months.filter((m) => !m.inputs).map((m) => m.month);
  const period = months.length === 1
    ? { lines: months[0]!.lines, totals: months[0]!.totals }
    : finish(addLines(months.map((m) => m.lines)), missing.length === 0);
  return { from, to, months, missing, noPower: months.filter((m) => m.powerDays === 0).map((m) => m.month), ...period };
}
