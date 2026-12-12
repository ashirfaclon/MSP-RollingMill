/**
 * LSM costing — the plant's own conversion cost sheet ("EBIDITA & CONVERSION COST NOV LSM.xls", kept out of git; the
 * user, 12 Dec 2026), replacing the CA inputs on LSM as on HSM and RMD. Row by row as the sheet (its CONVERSION COST
 * and ebidita sheets), each a quantity × a rate → ₹, and ₹ per MT of production (modules/ca/sheet-costing.ts):
 *   Production (the billet), Burning loss, Short length, End cut, Miss roll, F. end cut
 *                       ERP log sheet (PRODUTION_MT, B_LOSS_MT, SHORTLENGTH_MT, ENDCUT_MT, MISROLL_MT, REJECT_MT — the
 *                       sheet's "F. End Cut": Nov 2026 matched every one of them exactly) × the typed ₹/MT
 *   Power               the Daily Power Consumption Record's kWh × the typed ₹/kWh
 *   Spares & stores, Roll, Salary, Contract worker, Admin / corporate, H.O., Logistic & freight, Aux power (corp),
 *   Local admin expense, Automobile
 *                       typed ₹ for the month
 *   Sales commission    typed ₹/MT × production
 * The sheet's selling price, EBITDA, depreciation and interest are not on the dashboard (the user chose the conversion
 * cost panel only).
 */
import type { Env } from '../../config/env';
import type { LsmCostingInputs, LsmCostingReport, LsmCostLine } from '../../contracts';
import { LSM_COSTING_FIELDS, savedLsmCosting } from '../forms-db/costing.store';
import { sheetAddLines, sheetCosting, sheetFinish, sheetRow } from '../ca/sheet-costing';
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

const LUMPS = [
  ['spares', 'Spares & stores', 'sparesRs'], ['roll', 'Roll', 'rollRs'], ['salary', 'Salary to employees', 'salaryRs'],
  ['contract', 'Contract workers', 'contractRs'], ['admin', 'Admin / corporate', 'adminRs'], ['headOffice', 'H.O.', 'headOfficeRs'],
  ['logistics', 'Logistic & freight', 'logisticsRs'], ['auxPower', 'Aux power (corp)', 'auxPowerRs'],
  ['localAdmin', 'Local admin expense', 'localAdminRs'], ['automobile', 'Automobile', 'automobileRs'],
] as const;

/** One month's (or part month's) rows, in the sheet's order, before the per-MT figures. */
export function lsmCostLines(i: LsmCostingInputs | null, q: LsmCostQuantities, share: number): LsmCostLine[] {
  return [
    sheetRow.material('production', 'Production (billet)', i?.productionRate ?? null, q.productionMt),
    sheetRow.material('burningLoss', 'Burning loss', i?.burningLossRate ?? null, q.burningLossMt),
    sheetRow.material('shortLength', 'Short length', i?.shortLengthRate ?? null, q.shortLengthMt),
    sheetRow.material('endCut', 'End cut', i?.endCutRate ?? null, q.endCutMt),
    sheetRow.material('missRoll', 'Miss roll', i?.missRollRate ?? null, q.missRollMt),
    sheetRow.material('frontEndCut', 'F. end cut', i?.frontEndCutRate ?? null, q.frontEndCutMt),
    sheetRow.power(i?.powerRate ?? null, q.powerKwh, q.productionMt),
    ...LUMPS.map(([key, label, f]) => sheetRow.lump(key, label, i ? i[f] : null, share)),
    sheetRow.perMt('salesCommission', 'Sales commission', i?.salesCommissionPerMt ?? null, q.productionMt),
  ];
}

/** Kept for the tests and callers: the shared sheet's totals and month adding. */
export const lsmFinish = sheetFinish;
export const lsmAddLines = sheetAddLines;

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

export function lsmCosting(env: Env, from: string, to: string, nowMs = Date.now()): Promise<LsmCostingReport> {
  return sheetCosting<LsmCostingInputs, LsmCostQuantities>(
    { saved: savedLsmCosting, fields: LSM_COSTING_FIELDS, quantities, lines: lsmCostLines }, env, from, to, nowMs);
}
