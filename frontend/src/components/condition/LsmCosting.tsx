/**
 * LSM's costing sheet ("EBIDITA & CONVERSION COST NOV LSM.xls"; the user, 12 Dec 2026) — what is LSM's own in the
 * shared costing panel (SheetCosting.tsx): its sources, formulas and Edit costing fields.
 */
import type { SheetMillConfig } from './SheetCosting';

export const LSM_COSTING: SheetMillConfig = {
  mill: 'lsm',
  powerForm: 'Daily Power Consumption Record',
  sources: [
    { name: 'ERP', rows: [['Table', 'ATTR_TRAN_DATA_BODY, Production Log Sheet (USER_CODE FA-LP-P)'], ['Field', 'PRODUTION_MT, B_LOSS_MT (burning loss), SHORTLENGTH_MT, ENDCUT_MT, MISROLL_MT, REJECT_MT (F. end cut)']] },
    { name: 'Logbook', rows: [['Form', 'Electrical Logbook → Daily Power Consumption Record'], ['Field', 'kWh per day']] },
    { name: 'Dashboard', rows: [['Edit costing', 'the month\'s rates (billet, losses, power), spares & stores, roll, salary, contract workers, admin / corporate, H.O., logistic & freight, aux power, local admin, automobile, sales commission — saved to the logbook (ca-inputs/lsm-costing)']] },
  ],
  formula: [
    'Each row = quantity × rate (₹); ₹/MT = the row\'s ₹ ÷ production — as the plant\'s costing sheet',
    'Total billet consumed = production + burning loss + short length + end cut + miss roll + F. end cut; % = row ÷ that total',
    'F. end cut = the ERP\'s REJECT_MT (the sheet\'s F. End Cut — November 2026 matched it exactly)',
    'Power ₹ = kWh (Daily Power Consumption Record) × the power rate; kWh/MT and power ₹/MT ÷ production',
    'Losses cost ₹/MT = burning loss + short length + end cut + miss roll + F. end cut ₹, ÷ production',
    'Conversion cost = losses + power + spares & stores + roll + salary + contract workers + admin / corporate + H.O. + logistic & freight + aux power + local admin + automobile + sales commission, ÷ production (the sheet\'s Total Expenses − the billet rate)',
    'Total expenses = the billet ₹ + conversion cost ₹, ÷ production',
    'Part of a month: ERP and power-form quantities for its days, the month\'s rates, typed ₹ by the share of the month\'s days; several months: ₹ and MT added up, ÷ the period\'s production',
    'A day without a power entry adds no power (flagged on the panel)',
  ],
  fields: [
    { group: 'Rates · ₹ per MT', items: [
      { key: 'productionRate', label: 'Billet (production)' }, { key: 'burningLossRate', label: 'Burning loss' },
      { key: 'shortLengthRate', label: 'Short length' }, { key: 'endCutRate', label: 'End cut' },
      { key: 'missRollRate', label: 'Miss roll' }, { key: 'frontEndCutRate', label: 'F. end cut' },
    ] },
    { group: 'Power', items: [{ key: 'powerRate', label: 'Power rate (₹ per kWh)' }] },
    { group: 'Costs for the month · ₹', items: [
      { key: 'sparesRs', label: 'Spares & stores' }, { key: 'rollRs', label: 'Roll' }, { key: 'salaryRs', label: 'Salary to employees' },
      { key: 'contractRs', label: 'Contract workers' }, { key: 'adminRs', label: 'Admin / corporate' }, { key: 'headOfficeRs', label: 'H.O.' },
      { key: 'logisticsRs', label: 'Logistic & freight' }, { key: 'auxPowerRs', label: 'Aux power (corp)' },
      { key: 'localAdminRs', label: 'Local admin expense' }, { key: 'automobileRs', label: 'Automobile' },
    ] },
    { group: 'Sales commission', items: [{ key: 'salesCommissionPerMt', label: 'Sales commission (₹ per MT)' }] },
  ],
  note: 'Production, burning loss, short length, end cut, miss roll and F. end cut (REJECT_MT) come from the ERP; power kWh from the Daily Power Consumption Record.',
};
