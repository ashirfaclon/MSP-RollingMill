/**
 * GET /api/ca/:mill — Condition Analytics costing: the month's CA inputs (logbook CA Inputs form,
 * filled on the dashboard) with the mill's production, running hours, power and yield.
 */

/** The nine CA inputs, as the popup and the form hold them. */
export interface CaInputs {
  benchmarkRateTph: number;
  benchmarkKwhPerMt: number;
  standardYieldPct: number;
  tariffActual: number;
  tariffStandard: number;
  /** ₹ for the whole month. */
  otherConversionActualRs: number;
  otherConversionStandard: number;
  netMaterialPerMt: number;
  contributionPerMt: number;
}

/** What the mill's own sources give for the period (each null when its source has nothing). */
export interface CaActual {
  /** Production, MT — the mill's ERP log sheet (the measure of its Actual rate card). */
  mt: number | null;
  runH: number | null;
  rateTph: number | null;
  /** Power, kWh — the mill's power form. */
  kwh: number | null;
  /** kwh ÷ mt. */
  kwhPerMt: number | null;
  billetInputMt: number | null;
  /** Mass yield, % — the ERP log sheet. */
  yieldPct: number | null;
}

export interface CaKpis {
  /** max(0, benchmark rate − actual rate) × running hours, MT. */
  opportunityMt: number | null;
  /** Power ₹ (kWh × actual tariff) + other conversion ₹ (the month's, by the share of its days in the period). */
  conversionRs: number | null;
  conversionPerMt: number | null;
  /** benchmark kWh/MT × standard tariff + standard other conversion, ₹/MT. */
  standardPerMt: number | null;
  /** conversionPerMt − standardPerMt. */
  variancePerMt: number | null;
  /** The variance in ₹, three ways: tariff, energy use, other conversion (they add up to the total). */
  variance: { tariffRs: number; energyRs: number; otherRs: number; totalRs: number } | null;
  /** max(0, standard yield − actual yield) × billet input × net material, ₹. */
  yieldLossRs: number | null;
  /** opportunityMt × contribution, ₹. */
  marginRs: number | null;
  /** Other conversion actual ÷ production, ₹/MT. */
  otherActualPerMt: number | null;
}

export interface CaMonthPart {
  month: string;
  from: string;
  to: string;
  /** Days of the month in the period ÷ days of the month. */
  share: number;
  /** null: no CA inputs saved for the month. */
  inputs: CaInputs | null;
  actual: CaActual;
  kpis: CaKpis;
}

export interface CaReport {
  mill: string;
  from: string;
  to: string;
  /** One part per month of the period. */
  months: CaMonthPart[];
  /** Months of the period with no CA inputs saved (YYYY-MM). */
  missing: string[];
  /** The inputs over the period: a month's own; across months, weighted by days in the period. */
  inputs: CaInputs | null;
  actual: CaActual;
  /** Over the period: ₹ and MT added up across months; null when any month lacks what it needs. */
  kpis: CaKpis;
}

/**
 * HSM costing — the plant's own conversion cost sheet ("2026 Costing - SEP26.xlsx", the user, 7 Dec 2026), replacing
 * the CA inputs on HSM. The month's typed figures (rates, side trimming, lump sums, recoiler — capex removed, the user 9 Dec 2026); every quantity
 * else comes from the ERP log sheet and the Billet Heater Performance & Mill Power form.
 */
export interface HsmCostingInputs {
  /** ₹ per MT. */
  productionRate: number;
  burningLossRate: number;
  missRollRate: number;
  sideTrimmingRate: number;
  endCutRate: number;
  rejectRate: number;
  /** MT in the month — not in the ERP. */
  sideTrimmingMt: number;
  /** ₹ per kWh, every power row. */
  powerRate: number;
  /** ₹ for the month. */
  sparesRs: number;
  rollRs: number;
  salaryRs: number;
  contractRs: number;
  /** MT recoiled in the month, and ₹ per MT recoiled. */
  recoilerMt: number;
  recoilerRate: number;
}
export type HsmCostingKey = keyof HsmCostingInputs;

/** One row of the sheet. */
export interface HsmCostLine {
  key: string;
  label: string;
  group: 'material' | 'power' | 'other';
  /** Where the quantity comes from. */
  source: 'erp' | 'form' | 'typed';
  /** ₹ per unit (MT, kWh or recoiled MT); null for a lump sum. */
  rate: number | null;
  /** MT (material, recoiler) or kWh (power); null when its source has nothing. */
  qty: number | null;
  /** Power rows: MT the kWh are for, and kWh ÷ that MT. */
  mt?: number | null;
  kwhPerMt?: number | null;
  /** Material rows: qty ÷ total billet consumed × 100. */
  pct?: number | null;
  rs: number | null;
  /** rs ÷ production. */
  rsPerMt: number | null;
}

export interface HsmCostingTotals {
  productionMt: number | null;
  /** Production + every loss row (side trimming included). */
  billetConsumedMt: number | null;
  /** Material rows' ₹ (production and every loss — reject included). */
  materialRs: number | null;
  powerKwh: number | null;
  /** powerKwh ÷ production. */
  powerKwhPerMt: number | null;
  powerRs: number | null;
  powerPerMt: number | null;
  /** Losses + power + spares, roll, salary, contract, recoiler — ₹ and ÷ production: the Conversion cost. */
  variableRs: number | null;
  conversionPerMt: number | null;
  /** Production ₹ + variable ₹, and ÷ production. */
  totalRs: number | null;
  totalPerMt: number | null;
}

export interface HsmCostingMonth {
  month: string;
  from: string;
  to: string;
  /** Days of the month in the period ÷ days of the month: the share of its lump sums that counts. */
  share: number;
  /** null: no costing saved for the month. */
  inputs: HsmCostingInputs | null;
  /** Days with a Billet Heater & Mill Power entry; 0: power not filled. */
  powerDays: number;
  lines: HsmCostLine[];
  totals: HsmCostingTotals;
}

export interface HsmCostingReport {
  from: string;
  to: string;
  months: HsmCostingMonth[];
  /** Months with no costing saved (YYYY-MM): the period's totals are then NA. */
  missing: string[];
  /** Months with no power entry: their power rows are "not filled" and the totals leave power out. */
  noPower: string[];
  lines: HsmCostLine[];
  totals: HsmCostingTotals;
}

/** GET /api/forms/{hsm,rmd}/costing?month= — a month's typed costing figures. */
export interface SavedCosting<K extends string> {
  month: string;
  saved: boolean;
  values: Record<K, number | null>;
  savedAt: string | null;
  savedBy: string | null;
}
/** POST /api/forms/{hsm,rmd}/costing */
export interface CostingSaveBody<K extends string> {
  month: string;
  values: Record<K, number>;
}
export type SavedHsmCosting = SavedCosting<HsmCostingKey>;
export type HsmCostingSaveBody = CostingSaveBody<HsmCostingKey>;

/**
 * LSM costing — the plant's own conversion cost sheet ("EBIDITA & CONVERSION COST NOV LSM.xls", kept out of git; the
 * user, 12 Dec 2026), replacing the CA inputs on LSM. The month's typed figures; production and the losses come from
 * the ERP log sheet, power kWh from the Daily Power Consumption Record.
 */
export interface LsmCostingInputs {
  /** ₹ per MT: the billet (production), and each loss. */
  productionRate: number;
  burningLossRate: number;
  shortLengthRate: number;
  endCutRate: number;
  missRollRate: number;
  frontEndCutRate: number;
  /** ₹ per kWh. */
  powerRate: number;
  /** ₹ for the month. */
  sparesRs: number;
  rollRs: number;
  salaryRs: number;
  contractRs: number;
  adminRs: number;
  headOfficeRs: number;
  logisticsRs: number;
  auxPowerRs: number;
  localAdminRs: number;
  automobileRs: number;
  /** ₹ per MT of production. */
  salesCommissionPerMt: number;
}
export type LsmCostingKey = keyof LsmCostingInputs;
export type SavedLsmCosting = SavedCosting<LsmCostingKey>;
export type LsmCostingSaveBody = CostingSaveBody<LsmCostingKey>;
/**
 * LSM and RMS costing sheets share one shape (the billet and its losses from the ERP, power from the mill's power form,
 * the month's typed costs, sales commission per MT): a row is HSM's (material = the billet and its losses).
 */
export type SheetCostLine = HsmCostLine;
export type LsmCostLine = SheetCostLine;
export type RmsCostLine = SheetCostLine;

export interface SheetCostingTotals {
  productionMt: number | null;
  /** Production + every loss: the sheet's Total Billet Consume. */
  billetConsumedMt: number | null;
  /** The billet and the losses, ₹ (the sheet's Total Billet Consume ₹). */
  materialRs: number | null;
  /** The losses alone, ₹ and ÷ production. */
  lossRs: number | null;
  lossPerMt: number | null;
  powerKwh: number | null;
  powerKwhPerMt: number | null;
  powerRs: number | null;
  powerPerMt: number | null;
  /** Losses + power + every other row, ₹ and ÷ production: the sheet's Conversion Cost. */
  conversionRs: number | null;
  conversionPerMt: number | null;
  /** The billet ₹ + conversion ₹, and ÷ production: the sheet's Total Expenses. */
  totalRs: number | null;
  totalPerMt: number | null;
}
export type LsmCostingTotals = SheetCostingTotals;
export type RmsCostingTotals = SheetCostingTotals;

export interface SheetCostingMonth<I> {
  month: string;
  from: string;
  to: string;
  /** Days of the month in the period ÷ days of the month: the share of its lump sums that counts. */
  share: number;
  inputs: I | null;
  /** Days of the period a power entry is due (up to yesterday), and those with one. */
  days: number;
  powerDays: number;
  lines: SheetCostLine[];
  totals: SheetCostingTotals;
}

export interface SheetCostingReport<I> {
  from: string;
  to: string;
  months: SheetCostingMonth<I>[];
  /** Months with no costing saved: the period's ₹ are then NA. */
  missing: string[];
  /** Months whose power form misses days (some or all): power counts the days filled. */
  powerGaps: { month: string; days: number; powerDays: number }[];
  lines: SheetCostLine[];
  totals: SheetCostingTotals;
}
export type LsmCostingMonth = SheetCostingMonth<LsmCostingInputs>;
export type LsmCostingReport = SheetCostingReport<LsmCostingInputs>;

/**
 * RMS costing — the plant's own operating profit sheet ("Cost Sheet RMS Main.xlsx", kept out of git; the user,
 * 12 Dec 2026), replacing the CA inputs on RMS. Admin, admin electrical, H.O., logistic, automobile, spares & stores and
 * sales commission are ₹ per MT of production (as the sheet's figures are); salary, contract workers and roll ₹ for the
 * month (the user, 12 Dec 2026).
 */
export interface RmsCostingInputs {
  /** ₹ per MT: the billet (production), and each loss. */
  productionRate: number;
  burningLossRate: number;
  endCutRate: number;
  frontEndCutRate: number;
  missRollRate: number;
  /** ₹ per kWh. */
  powerRate: number;
  /** ₹ per MT of production. */
  sparesPerMt: number;
  adminPerMt: number;
  adminElectricalPerMt: number;
  headOfficePerMt: number;
  logisticsPerMt: number;
  automobilePerMt: number;
  salesCommissionPerMt: number;
  /** ₹ for the month. */
  salaryRs: number;
  contractRs: number;
  rollRs: number;
}
export type RmsCostingKey = keyof RmsCostingInputs;
export type SavedRmsCosting = SavedCosting<RmsCostingKey>;
export type RmsCostingSaveBody = CostingSaveBody<RmsCostingKey>;
export type RmsCostingMonth = SheetCostingMonth<RmsCostingInputs>;
export type RmsCostingReport = SheetCostingReport<RmsCostingInputs>;

/**
 * RMD costing — the plant's own conversion cost sheet (the user, 7 Dec 2026; as the plant annotated it, 9 Dec 2026),
 * replacing the CA inputs on RMD: Online, Offline and Online + Offline columns. The month's typed figures — every rate
 * one figure for both rollings (the user, 9 Dec 2026).
 */
export interface RmdCostingInputs {
  /** ₹ per MT of each loss. */
  missRollRate: number;
  endCutRate: number;
  chipOffRate: number;
  burningLossRate: number;
  shortLengthRate: number;
  /** ₹ per kWh (kWh/MT from the dashboard). */
  powerRate: number;
  /** ₹ per MT of coal (coal MT from the dashboard, Offline). */
  coalRate: number;
  /** ₹ for the month, split between Online and Offline by production. */
  rollRs: number;
  storeRs: number;
  brandingRs: number;
  contractorRs: number;
  loadingContractorRs: number;
  /** ₹ for the month, Online only (as the sheet). */
  salaryRs: number;
  /** ₹ for the month, Offline only (as the sheet). */
  pciRs: number;
  reheatingRs: number;
  /** ₹ per MT of each rolling's production — one rate for Online, one for Offline (the user, 9 Dec 2026). */
  salesCommissionOnlinePerMt: number;
  salesCommissionOfflinePerMt: number;
}
export type RmdCostingKey = keyof RmdCostingInputs;
export type SavedRmdCosting = SavedCosting<RmdCostingKey>;
export type RmdCostingSaveBody = CostingSaveBody<RmdCostingKey>;

export interface RmdCostLine {
  key: string;
  label: string;
  group: 'loss' | 'power' | 'other';
  source: 'erp' | 'typed';
  /** ₹ per MT (losses, coal, sales commission) or ₹ per kWh (power); null for a lump sum. */
  rate: number | null;
  /** MT (losses, coal) or kWh (power); null otherwise or when its source has nothing. */
  qty: number | null;
  /** Power: the Prime + SL its kWh are for (the days with both); coal: the Offline Prime + SL it is for. */
  mt?: number | null;
  /** Losses: qty ÷ billet consumption × 100. */
  pct?: number | null;
  /** Power: kWh ÷ mt — the dashboard's kWh/MT. */
  kwhPerMt?: number | null;
  /** Coal: kg per MT of Offline finish production (as the dashboard's coal). */
  kgPerMt?: number | null;
  rs: number | null;
  /** Losses: rs ÷ billet consumption; power: rs ÷ mt; the rest: rs ÷ finish production. */
  rsPerMt: number | null;
}
export interface RmdCostColumn {
  billetMt: number | null;
  productionMt: number | null;
  lines: RmdCostLine[];
  totals: {
    lossRs: number | null; lossPerMt: number | null;
    powerKwh: number | null; powerKwhPerMt: number | null; powerRs: number | null; powerPerMt: number | null;
    otherRs: number | null; otherPerMt: number | null;
    /** Every row: the sheet's Conversion Cost. */
    conversionRs: number | null; conversionPerMt: number | null;
  };
}
export type RmdCostColumns = Record<'online' | 'offline' | 'all', RmdCostColumn>;
export interface RmdCostingMonth {
  month: string;
  from: string;
  to: string;
  share: number;
  inputs: RmdCostingInputs | null;
  columns: RmdCostColumns;
}
export interface RmdCostingReport {
  from: string;
  to: string;
  months: RmdCostingMonth[];
  /** Months with no costing saved: the period's ₹ are then NA. */
  missing: string[];
  columns: RmdCostColumns;
}
