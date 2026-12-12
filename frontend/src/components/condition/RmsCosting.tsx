/**
 * RMS's costing sheet ("Cost Sheet RMS Main.xlsx"; the user, 12 Dec 2026) — what is RMS's own in the shared costing
 * panel (SheetCosting.tsx): its sources, formulas and Edit costing fields. Spares, admin, admin electrical, H.O.,
 * logistic, automobile and sales commission are ₹ per MT (as the sheet's figures are); salary, contract workers and
 * roll ₹ for the month (the user).
 */
import type { SheetMillConfig } from './SheetCosting';

export const RMS_COSTING: SheetMillConfig = {
  mill: 'rms',
  powerForm: 'RMS Daily Power Consumption Record',
  sources: [
    { name: 'ERP', rows: [['Table', 'ATTR_TRAN_DATA_HEAD / BODY, log sheet L5P (division RS)'], ['Field', 'PRODUCTION_MT, BURNING_LOSS_MT1 + 2, ENDCUT_MT1 + 2, REJECT_MT1 + 2 (F. end cut), MISROLL_MT1 + 2 — as entered']] },
    { name: 'Logbook', rows: [['Form', 'RMS Electrical Logbook → Daily Power Consumption Record'], ['Field', 'VCB-1 + VCB-2 − HSM share − crusher − colony (the Specific energy card\'s RMS power), as entered']] },
    { name: 'Dashboard', rows: [['Edit costing', 'the month\'s rates (billet, losses, power), spares & stores, admin, admin electrical, H.O., logistic, automobile and sales commission per MT, salary, contract workers and roll for the month — saved to the logbook (ca-inputs/rms-costing)']] },
  ],
  formula: [
    'Each row = quantity × rate (₹); ₹/MT = the row\'s ₹ ÷ production — as the plant\'s operating profit sheet',
    'Total billet consumed = production + burning loss + end cut + F. end cut + miss roll (the ERP\'s losses as entered); % = row ÷ that total',
    'F. end cut = the ERP\'s REJECT_MT (the sheet\'s F End Cut)',
    'Power ₹ = kWh (the RMS power form: VCB-1 + VCB-2 − the HSM share, crusher and colony) × the power rate; kWh/MT and power ₹/MT ÷ production',
    'Losses cost ₹/MT = burning loss + end cut + F. end cut + miss roll ₹, ÷ production',
    'Spares & stores, admin, admin / corporate electrical, H.O., logistic & freight, automobile, sales commission = the typed ₹ per MT × production',
    'Conversion cost = losses + power + every other row, ÷ production (the sheet\'s Total Expenses − the billet rate); Total expenses = the billet ₹ + conversion cost ₹, ÷ production',
    'Part of a month: ERP and power-form quantities for its days, the month\'s rates, the month\'s ₹ by the share of its days; several months: ₹ and MT added up, ÷ the period\'s production',
  ],
  fields: [
    { group: 'Rates · ₹ per MT', items: [
      { key: 'productionRate', label: 'Billet (production)' }, { key: 'burningLossRate', label: 'Burning loss' },
      { key: 'endCutRate', label: 'End cut' }, { key: 'frontEndCutRate', label: 'F. end cut' }, { key: 'missRollRate', label: 'Miss roll' },
    ] },
    { group: 'Power', items: [{ key: 'powerRate', label: 'Power rate (₹ per kWh)' }] },
    { group: 'Costs · ₹ per MT of production', items: [
      { key: 'sparesPerMt', label: 'Spares & stores' }, { key: 'adminPerMt', label: 'Admin' },
      { key: 'adminElectricalPerMt', label: 'Admin / corporate electrical' }, { key: 'headOfficePerMt', label: 'H.O.' },
      { key: 'logisticsPerMt', label: 'Logistic & freight' }, { key: 'automobilePerMt', label: 'Automobile' },
      { key: 'salesCommissionPerMt', label: 'Sales commission' },
    ] },
    { group: 'Costs for the month · ₹', items: [
      { key: 'salaryRs', label: 'Salary to employees' }, { key: 'contractRs', label: 'Contract workers' }, { key: 'rollRs', label: 'Roll' },
    ] },
  ],
  note: 'Production, burning loss, end cut, F. end cut (REJECT_MT) and miss roll come from the ERP; power kWh from the RMS Daily Power Consumption Record.',
};
