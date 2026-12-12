/**
 * RMS costing (the plant's operating profit sheet, the user 12 Dec 2026), built on the shared LSM / RMS sheet. Made-up
 * figures worked by hand from the sheet's formulas — never the plant's (kept out of git).
 */
import { describe, expect, test } from 'vitest';
import type { RmsCostingInputs } from '../../src/contracts';
import { millOfPath } from '../../src/modules/auth/access';
import { sheetAddLines, sheetFinish } from '../../src/modules/ca/sheet-costing';
import { rmsCostLines, type RmsCostQuantities } from '../../src/modules/rms/costing.service';

const inputs: RmsCostingInputs = {
  productionRate: 40000, burningLossRate: 33000, endCutRate: 6000, frontEndCutRate: 6000, missRollRate: 6000, powerRate: 5,
  sparesPerMt: 400, adminPerMt: 300, adminElectricalPerMt: 10, headOfficePerMt: 60, logisticsPerMt: 0, automobilePerMt: 50,
  salesCommissionPerMt: 150, salaryRs: 200000, contractRs: 300000, rollRs: 100000,
};
const q: RmsCostQuantities = { productionMt: 2000, burningLossMt: 30, endCutMt: 80, frontEndCutMt: 5, missRollMt: 6, powerKwh: 160000, powerDates: [] };
const line = (lines: { key: string }[], k: string) => lines.find((l) => l.key === k) as unknown as Record<string, number | null>;

describe('RMS costing — as the sheet, its slips fixed', () => {
  test('the sheet\'s rows, in its order; no short length', () => {
    expect(rmsCostLines(inputs, q, 1).map((l) => l.key)).toEqual([
      'production', 'burningLoss', 'endCut', 'frontEndCut', 'missRoll', 'power',
      'spares', 'salary', 'contract', 'roll', 'admin', 'adminElectrical', 'headOffice', 'logistics', 'automobile', 'salesCommission',
    ]);
  });

  test('losses × rate; per-MT costs × production; the month\'s costs as typed; ₹/MT ÷ production', () => {
    const { lines, totals } = sheetFinish(rmsCostLines(inputs, q, 1), true);
    // Burning loss 30 × 33,000 = 9,90,000 → 495 ₹/MT; end cut 80 × 6,000 → 240; F. end cut 15; miss roll 18 → losses 768.
    expect(line(lines, 'burningLoss')).toMatchObject({ rs: 990000, rsPerMt: 495 });
    expect(totals.lossPerMt).toBe(768);
    // Spares 400 ₹/MT × 2,000 MT = 8,00,000 — counted (the sheet left it out); salary 2,00,000 → 100 ₹/MT.
    expect(line(lines, 'spares')).toMatchObject({ rate: 400, rs: 800000, rsPerMt: 400 });
    expect(line(lines, 'salary')).toMatchObject({ rate: null, rs: 200000, rsPerMt: 100 });
    // Power 1,60,000 kWh × 5 = 8,00,000 → 400 ₹/MT, 80 kWh/MT.
    expect(line(lines, 'power')).toMatchObject({ rsPerMt: 400, kwhPerMt: 80 });
    // Others: 400 + 300 + 10 + 60 + 0 + 50 + 150 per MT + (2,00,000 + 3,00,000 + 1,00,000) ÷ 2,000 = 970 + 300 = 1,270.
    // Conversion = 768 + 400 + 1,270 = 2,438; total = 40,000 + 2,438.
    expect(totals).toMatchObject({ billetConsumedMt: 2121, conversionPerMt: 2438, totalPerMt: 42438 });
  });

  test('part of a month: the month\'s ₹ by the share of days; per-MT costs on the days\' production', () => {
    const { totals } = sheetFinish(rmsCostLines(inputs, q, 0.5), true);
    // Month's ₹ halved: 3,00,000 ÷ 2,000 = 150 instead of 300.
    expect(totals.conversionPerMt).toBe(2288);
  });

  test('several months: a per-MT row\'s rate kept, or its ₹ ÷ production when it differs', () => {
    const a = rmsCostLines(inputs, q, 1);
    const b = rmsCostLines({ ...inputs, adminPerMt: 500 }, q, 1);
    const two = sheetFinish(sheetAddLines([a, b]), true);
    expect(line(two.lines, 'spares')).toMatchObject({ rate: 400 });
    expect(line(two.lines, 'admin')).toMatchObject({ rate: 400, rs: 1_600_000 });
  });
});

test('RMS costing is RMS\'s in the per-mill access', () => {
  expect(millOfPath('/api/forms/rms/costing?month=2026-11')).toBe('rms');
  expect(millOfPath('/api/rms/costing?from=2026-11-01&to=2026-11-30')).toBe('rms');
});
