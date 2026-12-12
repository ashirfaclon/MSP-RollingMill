/**
 * LSM costing (the plant's conversion cost sheet, the user 12 Dec 2026). Made-up figures worked by hand from the sheet's
 * formulas — never the plant's (kept out of git).
 */
import { describe, expect, test } from 'vitest';
import type { LsmCostingInputs } from '../../src/contracts';
import { millOfPath } from '../../src/modules/auth/access';
import { lsmAddLines, lsmCostLines, lsmFinish, type LsmCostQuantities } from '../../src/modules/lsm/costing.service';

const inputs: LsmCostingInputs = {
  productionRate: 40000, burningLossRate: 30000, shortLengthRate: 5000, endCutRate: 5000, missRollRate: 5000, frontEndCutRate: 5000,
  powerRate: 6, sparesRs: 100000, rollRs: 50000, salaryRs: 20000, contractRs: 30000, adminRs: 10000, headOfficeRs: 5000,
  logisticsRs: 2000, auxPowerRs: 1000, localAdminRs: 0, automobileRs: 0, salesCommissionPerMt: 50,
};
const q: LsmCostQuantities = {
  productionMt: 1000, burningLossMt: 10, shortLengthMt: 5, endCutMt: 20, missRollMt: 4, frontEndCutMt: 1, powerKwh: 50000, powerDates: [],
};
const line = (lines: { key: string }[], k: string) => lines.find((l) => l.key === k) as unknown as Record<string, number | null>;

describe('LSM costing — as the sheet', () => {
  test('each row = quantity × rate; ₹/MT ÷ production; the totals', () => {
    const { lines, totals } = lsmFinish(lsmCostLines(inputs, q, 1), true);
    // Burning loss 10 MT × 30,000 = 3,00,000 → 300 ₹/MT; % of 1,040 MT billet consumed.
    expect(line(lines, 'burningLoss')).toMatchObject({ rs: 300000, rsPerMt: 300 });
    expect(line(lines, 'burningLoss').pct).toBeCloseTo((10 / 1040) * 100, 6);
    expect(line(lines, 'frontEndCut')).toMatchObject({ qty: 1, rs: 5000, rsPerMt: 5 });
    expect(line(lines, 'production')).toMatchObject({ rs: 40_000_000, rsPerMt: 40000 });
    expect(line(lines, 'power')).toMatchObject({ rs: 300000, rsPerMt: 300, kwhPerMt: 50 });
    expect(line(lines, 'salesCommission')).toMatchObject({ rate: 50, rs: 50000, rsPerMt: 50 });
    expect(totals.billetConsumedMt).toBe(1040);
    // Losses 4,50,000 → 450; power 300; others 2,18,000 + 50,000 commission → 268; conversion 1,018 ₹/MT.
    expect(totals).toMatchObject({ lossRs: 450000, lossPerMt: 450, powerPerMt: 300, conversionRs: 1_018_000, conversionPerMt: 1018 });
    expect(totals).toMatchObject({ totalRs: 41_018_000, totalPerMt: 41018 });
  });

  test('part of a month: the month\'s typed ₹ by its share of days; sales commission on the days\' production', () => {
    const { totals } = lsmFinish(lsmCostLines(inputs, q, 0.5), true);
    // Others: 2,18,000 × 0.5 + 50,000 = 1,59,000 → 159; conversion 450 + 300 + 159.
    expect(totals.conversionPerMt).toBe(909);
  });

  test('no costing saved: quantities shown, every ₹ NA', () => {
    const { lines, totals } = lsmFinish(lsmCostLines(null, q, 1), false);
    expect(line(lines, 'endCut')).toMatchObject({ qty: 20, rate: null, rs: null });
    expect(totals).toMatchObject({ productionMt: 1000, billetConsumedMt: 1040, conversionPerMt: null, lossPerMt: null, powerPerMt: null, totalPerMt: null });
  });

  test('no power entry: power adds nothing, the rest still adds up', () => {
    const { totals } = lsmFinish(lsmCostLines(inputs, { ...q, powerKwh: null }, 1), true);
    expect(totals).toMatchObject({ powerRs: null, conversionPerMt: 718 });
  });

  test('several months: ₹ and MT added up; a month with no costing leaves every ₹ NA, the power row too', () => {
    const month = lsmCostLines(inputs, q, 1);
    const two = lsmFinish(lsmAddLines([month, month]), true);
    expect(two.totals).toMatchObject({ productionMt: 2000, conversionPerMt: 1018 });
    expect(line(two.lines, 'power')).toMatchObject({ rate: 6, qty: 100000 });
    const gap = lsmFinish(lsmAddLines([month, lsmCostLines(null, q, 1)]), false);
    expect(gap.totals.conversionPerMt).toBeNull();
    expect(line(gap.lines, 'power')).toMatchObject({ rate: null, rs: null, qty: 100000 });
  });
});

test('LSM costing is LSM\'s: its form and its report belong to LSM in the per-mill access', () => {
  expect(millOfPath('/api/forms/lsm/costing?month=2026-11')).toBe('lsm');
  expect(millOfPath('/api/lsm/costing?from=2026-11-01&to=2026-11-30')).toBe('lsm');
});
