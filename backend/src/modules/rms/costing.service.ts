/**
 * RMS costing — the plant's own operating profit sheet ("Cost Sheet RMS Main.xlsx", kept out of git; the user,
 * 12 Dec 2026), replacing the CA inputs on RMS as on HSM, RMD and LSM. Row by row as the sheet, each a quantity × a
 * rate → ₹, and ₹ per MT of production (modules/ca/sheet-costing.ts):
 *   Production (the billet), Burning loss, End cut, F. end cut, Miss roll
 *                       ERP log sheet as entered (PRODUCTION_MT, BURNING_LOSS_MT1 + 2, ENDCUT_MT1 + 2, REJECT_MT1 + 2 —
 *                       the sheet's "F End Cut", as LSM's —, MISROLL_MT1 + 2) × the typed ₹/MT. The sheet spreads the
 *                       whole billet − production gap over its four losses; the ERP's own figures are used (the user)
 *   Power               the dashboard's RMS power (the RMS Daily Power Consumption Record: VCB-1 + VCB-2 − the HSM share,
 *                       crusher and colony — the Specific energy card's), as entered, × the typed ₹/kWh
 *   Spares & stores, Admin, Admin / corporate electrical, H.O., Logistic & freight, Automobile, Sales commission
 *                       typed ₹ per MT × production (the sheet's figures are per MT — the user)
 *   Salary, Contract workers, Roll
 *                       typed ₹ for the month
 * The sheet's slips are not carried: spares typed in the rate column and never multiplied, the per-MT figures typed in
 * the ₹ column, sales commission left out of the ₹ total. Its selling price, EBITDA, depreciation and interest are not
 * on the dashboard (the conversion cost panel only, as LSM).
 */
import type { Env } from '../../config/env';
import type { RmsCostingInputs, RmsCostingReport, RmsCostLine } from '../../contracts';
import { RMS_COSTING_FIELDS, savedRmsCosting } from '../forms-db/costing.store';
import { sheetCosting, sheetRow } from '../ca/sheet-costing';
import { rmsPowerReport } from '../power/power.service';
import { rmsProduction } from './production.service';

export interface RmsCostQuantities {
  productionMt: number | null;
  burningLossMt: number | null;
  endCutMt: number | null;
  /** The sheet's F End Cut = the ERP's REJECT_MT. */
  frontEndCutMt: number | null;
  missRollMt: number | null;
  powerKwh: number | null;
  powerDates: string[];
}

const PER_MT = [
  ['spares', 'Spares & stores', 'sparesPerMt'], ['admin', 'Admin', 'adminPerMt'],
  ['adminElectrical', 'Admin / corporate electrical', 'adminElectricalPerMt'], ['headOffice', 'H.O.', 'headOfficePerMt'],
  ['logistics', 'Logistic & freight', 'logisticsPerMt'], ['automobile', 'Automobile', 'automobilePerMt'],
] as const;
const LUMPS = [['salary', 'Salary to employees', 'salaryRs'], ['contract', 'Contract workers', 'contractRs'], ['roll', 'Roll', 'rollRs']] as const;

/** One month's (or part month's) rows, in the sheet's order, before the per-MT figures. */
export function rmsCostLines(i: RmsCostingInputs | null, q: RmsCostQuantities, share: number): RmsCostLine[] {
  return [
    sheetRow.material('production', 'Production (billet)', i?.productionRate ?? null, q.productionMt),
    sheetRow.material('burningLoss', 'Burning loss', i?.burningLossRate ?? null, q.burningLossMt),
    sheetRow.material('endCut', 'End cut', i?.endCutRate ?? null, q.endCutMt),
    sheetRow.material('frontEndCut', 'F. end cut', i?.frontEndCutRate ?? null, q.frontEndCutMt),
    sheetRow.material('missRoll', 'Miss roll', i?.missRollRate ?? null, q.missRollMt),
    sheetRow.power(i?.powerRate ?? null, q.powerKwh, q.productionMt),
    ...PER_MT.slice(0, 1).map(([key, label, f]) => sheetRow.perMt(key, label, i ? i[f] : null, q.productionMt)),
    ...LUMPS.map(([key, label, f]) => sheetRow.lump(key, label, i ? i[f] : null, share)),
    ...PER_MT.slice(1).map(([key, label, f]) => sheetRow.perMt(key, label, i ? i[f] : null, q.productionMt)),
    sheetRow.perMt('salesCommission', 'Sales commission', i?.salesCommissionPerMt ?? null, q.productionMt),
  ];
}

async function quantities(env: Env, from: string, to: string): Promise<RmsCostQuantities> {
  const t = rmsProduction(env, from, to, 'month').totals;
  const p = await rmsPowerReport(env, from, to);
  return {
    productionMt: t?.productionMt ?? null,
    burningLossMt: t?.burningLossMt ?? null, endCutMt: t?.endCutMt ?? null, frontEndCutMt: t?.rejectMt ?? null, missRollMt: t?.missRollMt ?? null,
    powerKwh: p.totals.kwh, powerDates: p.days.filter((d) => d.kwh != null).map((d) => d.date),
  };
}

export function rmsCosting(env: Env, from: string, to: string, nowMs = Date.now()): Promise<RmsCostingReport> {
  return sheetCosting<RmsCostingInputs, RmsCostQuantities>(
    { saved: savedRmsCosting, fields: RMS_COSTING_FIELDS, quantities, lines: rmsCostLines }, env, from, to, nowMs);
}
