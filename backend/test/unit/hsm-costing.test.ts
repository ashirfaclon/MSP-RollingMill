/**
 * HSM costing (the user, 7 Dec 2026): the plant's conversion cost sheet worked row by row. Made-up figures only (the
 * plant's own costing stays out of git — the user); the expected values are worked by hand from the sheet's
 * formulas, with the three slips the user agreed to fix: side trimming % ÷ total billet (not ÷ 2800), reject's ₹ in
 * the ₹ total, recoiler ₹/MT ÷ production (not ÷ MT recoiled).
 */
import { describe, expect, test } from 'vitest';
import type { HsmCostingInputs } from '../../src/contracts';
import { addLines, costLines, finish, type CostingQuantities } from '../../src/modules/hsm/costing.service';

const IN: HsmCostingInputs = {
  productionRate: 40000, burningLossRate: 39000, missRollRate: 5000, sideTrimmingRate: 5000, endCutRate: 5000, rejectRate: 5000,
  sideTrimmingMt: 20, powerRate: 6, sparesRs: 1_000_000, rollRs: 500_000, salaryRs: 1_500_000, contractRs: 2_000_000,
  recoilerMt: 4000, recoilerRate: 100, capexRs: 50_000,
};
const Q: CostingQuantities = {
  productionMt: 5000, burningLossMt: 50, missRollMt: 25, endCutMt: 100, rejectMt: 25,
  power: { cold: { mt: 100, kwh: 70_000 }, hot: { mt: 1000, kwh: 120_000 }, mill: { mt: 5000, kwh: 400_000 } },
  powerDays: 30,
};
const line = (r: ReturnType<typeof finish>, k: string) => r.lines.find((l) => l.key === k)!;
// By hand: losses 390 + 25 + 20 + 100 + 25 and other costs 200 + 100 + 300 + 400 + 80 = 1640 ₹/MT; power 708 ₹/MT.
const REST = 1640, POWER = 708;

describe('one month, as the sheet', () => {
  const r = finish(costLines(IN, Q, 1), true);

  test('billets and losses: ₹, ₹/MT and %', () => {
    expect(line(r, 'production')).toMatchObject({ rs: 200_000_000, rsPerMt: 40000 });
    expect(line(r, 'burningLoss')).toMatchObject({ rs: 1_950_000, rsPerMt: 390 });
    expect(line(r, 'missRoll').rsPerMt).toBe(25);
    expect(line(r, 'endCut').rsPerMt).toBe(100);
    expect(line(r, 'reject').rsPerMt).toBe(25);
    expect(line(r, 'sideTrimming')).toMatchObject({ qty: 20, rs: 100_000, rsPerMt: 20 });
    expect(r.totals.billetConsumedMt).toBe(5220);
    expect(line(r, 'production').pct).toBeCloseTo(5000 / 5220 * 100, 9);
    // Fixed: the sheet divides side trimming by 2800.
    expect(line(r, 'sideTrimming').pct).toBeCloseTo(20 / 5220 * 100, 9);
    // Fixed: reject's ₹ is in the ₹ total.
    expect(r.totals.materialRs).toBe(200_000_000 + 1_950_000 + 125_000 + 100_000 + 500_000 + 125_000);
  });

  test('power: kWh/MT per row, total ÷ the mill MT, ₹ = kWh × rate', () => {
    expect(line(r, 'cold').kwhPerMt).toBe(700);
    expect(line(r, 'hot').kwhPerMt).toBe(120);
    expect(line(r, 'mill')).toMatchObject({ kwhPerMt: 80, rs: 2_400_000, rsPerMt: 480 });
    expect(r.totals.powerKwh).toBe(590_000);
    expect(r.totals.powerKwhPerMt).toBe(118);
    expect(r.totals.powerPerMt).toBe(POWER);
  });

  test('other costs, conversion cost, total expenses, capex', () => {
    expect(line(r, 'spares').rsPerMt).toBe(200);
    expect(line(r, 'contract').rsPerMt).toBe(400);
    // Fixed: ÷ production (80), not the rate per MT recoiled (100).
    expect(line(r, 'recoiler')).toMatchObject({ qty: 4000, rs: 400_000, rsPerMt: 80 });
    expect(r.totals.conversionPerMt).toBeCloseTo(REST + POWER, 9);
    expect(r.totals.variableRs).toBe(REST * 5000 + 3_540_000);
    expect(r.totals.totalRs).toBe(200_000_000 + REST * 5000 + 3_540_000);
    expect(r.totals.totalPerMt).toBeCloseTo(40000 + REST + POWER, 9);
    // Capex shown, not in the totals.
    expect(r.totals.capexRs).toBe(50_000);
    expect(r.totals.capexPerMt).toBe(10);
  });
});

describe('periods', () => {
  test('half a month: ERP / form quantities as given, typed MT and ₹ by the share', () => {
    const r = finish(costLines(IN, Q, 0.5), true);
    expect(line(r, 'salary').rs).toBe(750_000);
    expect(line(r, 'sideTrimming').qty).toBe(10);
    expect(line(r, 'recoiler').qty).toBe(2000);
    expect(line(r, 'production').qty).toBe(5000);
  });

  test('no costing saved: quantities shown, every ₹ NA', () => {
    const r = finish(costLines(null, Q, 1), false);
    expect(line(r, 'burningLoss').qty).toBe(50);
    expect(line(r, 'burningLoss').rs).toBeNull();
    expect(r.totals.conversionPerMt).toBeNull();
    expect(r.totals.powerKwh).toBe(590_000);
  });

  test('no power entries: power rows not filled, the conversion cost without power', () => {
    const none = { mt: null, kwh: null };
    const r = finish(costLines(IN, { ...Q, power: { cold: none, hot: none, mill: none }, powerDays: 0 }, 1), true);
    expect(line(r, 'mill').rs).toBeNull();
    expect(r.totals.powerRs).toBeNull();
    expect(r.totals.conversionPerMt).toBeCloseTo(REST, 9);
  });

  test('power on some months only: power per MT over the power form\'s mill MT', () => {
    const none = { mt: null, kwh: null };
    const a = costLines(IN, { ...Q, power: { cold: none, hot: none, mill: none }, powerDays: 0 }, 1);
    const r = finish(addLines([a, costLines(IN, Q, 1)]), true);
    expect(r.totals.powerKwhPerMt).toBe(118);
    expect(r.totals.powerPerMt).toBe(POWER);
    expect(line(r, 'mill').rsPerMt).toBe(480);
  });

  test('two months: ₹ and MT added; a changed rate is the ₹ ÷ MT', () => {
    const r = finish(addLines([costLines(IN, Q, 1), costLines({ ...IN, burningLossRate: 41000 }, Q, 1)]), true);
    expect(line(r, 'production').qty).toBe(10000);
    expect(line(r, 'burningLoss').rate).toBe(40000);
    expect(line(r, 'missRoll').rate).toBe(5000);
    // The second month's burning loss costs 50 × 2000 more.
    expect(r.totals.conversionPerMt).toBeCloseTo((REST * 10000 + 100_000) / 10000 + POWER, 9);
  });
});
