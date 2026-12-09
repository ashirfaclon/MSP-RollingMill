/**
 * RMD costing (the user, 7 Dec 2026; as the plant annotated their sheet, 9 Dec 2026): Online, Offline and Online +
 * Offline columns. Made-up figures only (the plant's costing stays out of git); expected values worked by hand from the
 * sheet's formulas: billet consumption = finish + miss roll + end cut + chip off + burning loss; each loss % and ₹/MT ÷
 * billet consumption, its own rate; power = the dashboard's kWh/MT × ₹/kWh; coal = the ERP's MT × ₹ per MT of coal,
 * Offline only; the month's ₹ split by production (salary Online only; PCI, re-heating Offline only); sales commission
 * ₹/MT on all production; every other row ÷ finish production; one rate for both rollings.
 */
import { describe, expect, test } from 'vitest';
import type { RmdCostingInputs } from '../../src/contracts';
import { addColumns, billetOf, rmdColumns, type RmdCostQuantities } from '../../src/modules/rmd/costing.service';

const IN: RmdCostingInputs = {
  missRollRate: 6000, endCutRate: 5000, chipOffRate: 4000, burningLossRate: 30000, shortLengthRate: 3000,
  powerRate: 6, coalRate: 10_000,
  rollRs: 1_000_000, storeRs: 2_000_000, brandingRs: 500_000, contractorRs: 1_500_000, loadingContractorRs: 250_000,
  salaryRs: 4_000_000, pciRs: 100_000, reheatingRs: 200_000, salesCommissionOnlinePerMt: 400, salesCommissionOfflinePerMt: 500,
};
// Online 8000 MT, Offline 2000 MT: the month's split ₹ go 80 / 20.
const ON: RmdCostQuantities = { productionMt: 8000, missRollMt: 40, endCutMt: 120, chipOffMt: 40, burningLossMt: 80, shortLengthMt: 60, powerKwh: 800_000, powerMt: 8000, coalMt: null };
const OFF: RmdCostQuantities = { productionMt: 2000, missRollMt: 10, endCutMt: 30, chipOffMt: 0, burningLossMt: 40, shortLengthMt: 20, powerKwh: 240_000, powerMt: 2000, coalMt: 200 };
const Q = { online: ON, offline: OFF };
type Col = ReturnType<typeof rmdColumns>['online'];
const row = (c: Col, k: string) => c.lines.find((l) => l.key === k)!;

describe('one month, three columns', () => {
  const c = rmdColumns(IN, Q, 1);

  test('billet consumption = finish + miss roll + end cut + chip off + burning loss', () => {
    expect(billetOf(ON)).toBe(8280);
    expect(c.offline.billetMt).toBe(2080);
    expect(c.all.billetMt).toBe(10_360);
  });

  test('losses: each its own rate; % and ₹/MT ÷ billet consumption', () => {
    expect(row(c.online, 'missRoll')).toMatchObject({ rate: 6000, qty: 40, rs: 240_000 });
    expect(row(c.online, 'missRoll').rsPerMt).toBeCloseTo(240_000 / 8280, 9);
    expect(row(c.online, 'missRoll').pct).toBeCloseTo(40 / 8280 * 100, 9);
    expect(row(c.online, 'endCut').rsPerMt).toBeCloseTo(600_000 / 8280, 9);
    expect(row(c.online, 'chipOff').rsPerMt).toBeCloseTo(160_000 / 8280, 9);
    expect(row(c.online, 'burningLoss').rsPerMt).toBeCloseTo(2_400_000 / 8280, 9);
    expect(row(c.online, 'shortLength').rsPerMt).toBeCloseTo(180_000 / 8280, 9);
    expect(c.online.totals.lossPerMt).toBeCloseTo(3_580_000 / 8280, 9);
    // The combined column ÷ the combined billet consumption.
    expect(row(c.all, 'missRoll').rsPerMt).toBeCloseTo(300_000 / 10_360, 9);
  });

  test('power: the dashboard\'s kWh/MT × ₹/kWh', () => {
    expect(row(c.online, 'power')).toMatchObject({ qty: 800_000, kwhPerMt: 100, rsPerMt: 600 });
    expect(row(c.offline, 'power').rsPerMt).toBe(720);
    expect(row(c.all, 'power').kwhPerMt).toBe(104);
    expect(row(c.all, 'power').rsPerMt).toBeCloseTo(624, 9);
  });

  test('coal: MT × ₹ per MT of coal ÷ Offline production — Offline only', () => {
    expect(row(c.offline, 'coal')).toMatchObject({ qty: 200, rs: 2_000_000, rsPerMt: 1000, kgPerMt: 100 });
    expect(row(c.online, 'coal').rs).toBe(0);
    expect(row(c.all, 'coal').rsPerMt).toBe(200);
    expect(row(c.all, 'coal').kgPerMt).toBe(100);   // kg per MT of Offline production, as the dashboard
  });

  test('the month\'s ₹ by production; salary Online, PCI and re-heating Offline; sales commission on both', () => {
    expect(row(c.online, 'roll')).toMatchObject({ rs: 800_000, rsPerMt: 100 });
    expect(row(c.online, 'salary')).toMatchObject({ rs: 4_000_000, rsPerMt: 500 });
    expect(row(c.offline, 'salary').rs).toBe(0);
    expect(row(c.offline, 'pci').rsPerMt).toBe(50);
    expect(row(c.online, 'pci').rs).toBe(0);
    expect(row(c.offline, 'reheating').rsPerMt).toBe(100);
    expect(row(c.online, 'salesCommission')).toMatchObject({ rate: 400, rs: 3_200_000, rsPerMt: 400 });
    expect(row(c.offline, 'salesCommission')).toMatchObject({ rate: 500, rs: 1_000_000, rsPerMt: 500 });
    // Both: ₹ added ÷ all production; the rate is then ₹ ÷ MT.
    expect(row(c.all, 'salesCommission').rsPerMt).toBe(420);
    expect(row(c.all, 'salary').rsPerMt).toBe(400);
  });

  test('conversion cost = losses ₹/MT + power ₹/MT + other ₹/MT, as the sheet adds them', () => {
    // Online other: roll 100 + store 200 + branding 50 + salary 500 + contractor 150 + loading 25 + sales 400.
    expect(c.online.totals.otherPerMt).toBeCloseTo(1425, 9);
    expect(c.online.totals.conversionPerMt).toBeCloseTo(3_580_000 / 8280 + 600 + 1425, 9);
    // Offline other: roll 100 + store 200 + branding 50 + contractor 150 + loading 25 + coal 1000 + PCI 50 + re-heating 100 + sales 500.
    expect(c.offline.totals.otherPerMt).toBeCloseTo(2175, 9);
  });
});

describe('periods', () => {
  test('half a month: ERP MT as given, the month\'s ₹ by the share of days', () => {
    const c = rmdColumns(IN, Q, 0.5);
    expect(row(c.online, 'salary').rs).toBe(2_000_000);
    expect(row(c.online, 'roll').rs).toBe(400_000);
    expect(row(c.online, 'missRoll').rs).toBe(240_000);
  });

  test('no costing saved: MT and % shown, every ₹ NA', () => {
    const c = rmdColumns(null, Q, 1);
    expect(row(c.online, 'missRoll').qty).toBe(40);
    expect(row(c.online, 'missRoll').pct).toBeCloseTo(40 / 8280 * 100, 9);
    expect(row(c.online, 'missRoll').rs).toBeNull();
    expect(c.all.totals.conversionPerMt).toBeNull();
  });

  test('two months added: ₹ and MT, a changed rate = ₹ ÷ MT', () => {
    const a = rmdColumns(IN, Q, 1).online;
    const b = rmdColumns({ ...IN, missRollRate: 7000 }, Q, 1).online;
    const sum = addColumns([a, b], true);
    expect(sum.productionMt).toBe(16_000);
    expect(row(sum, 'missRoll').rate).toBe(6500);
    expect(row(sum, 'salary').rsPerMt).toBe(500);
    expect(row(sum, 'power').kwhPerMt).toBe(100);
  });
});
