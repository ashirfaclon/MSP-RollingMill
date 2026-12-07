/**
 * RMD costing (the user, 7 Dec 2026): the plant's conversion cost sheet — Online, Offline and Online + Offline
 * columns, every row ₹ per MT of finish production. Made-up figures only (the plant's costing stays out of git);
 * expected values worked by hand from the sheet's formulas and the agreed choices: losses = ERP MT × typed rate,
 * power = typed kWh/MT × ₹/kWh, the month's ₹ split by production (salary Online only; coal, PCI, re-heating Offline
 * only), sales commission ₹/MT on all production.
 */
import { describe, expect, test } from 'vitest';
import type { RmdCostingInputs } from '../../src/contracts';
import { addColumns, rmdColumns, type RmdCostQuantities } from '../../src/modules/rmd/costing.service';

const IN: RmdCostingInputs = {
  scrapRateOnline: 6000, burningLossRateOnline: 30000, shortLengthRateOnline: 3000,
  scrapRateOffline: 5000, burningLossRateOffline: 32000, shortLengthRateOffline: 2500,
  powerRate: 6, kwhPerMtOnline: 100, kwhPerMtOffline: 120,
  rollRs: 1_000_000, storeRs: 2_000_000, brandingRs: 500_000, contractorRs: 1_500_000, loadingContractorRs: 250_000,
  salaryRs: 4_000_000, coalRs: 1_000_000, pciRs: 100_000, reheatingRs: 200_000, salesCommissionPerMt: 400,
};
// Online 8000 MT, Offline 2000 MT: the month's split ₹ go 80 / 20.
const ON: RmdCostQuantities = { billetMt: 8300, productionMt: 8000, missRollMt: 40, endCutMt: 120, chipOffMt: 40, burningLossMt: 80, shortLengthMt: 60 };
const OFF: RmdCostQuantities = { billetMt: 2100, productionMt: 2000, missRollMt: 10, endCutMt: 30, chipOffMt: 0, burningLossMt: 40, shortLengthMt: 20 };
const Q = { online: ON, offline: OFF };
type Col = ReturnType<typeof rmdColumns>['online'];
const row = (c: Col, k: string) => c.lines.find((l) => l.key === k)!;

describe('one month, three columns', () => {
  const c = rmdColumns(IN, Q, 1);

  test('Online: losses = ERP MT × rate ÷ production, % ÷ billet', () => {
    expect(row(c.online, 'missRoll')).toMatchObject({ rate: 6000, qty: 40, rs: 240_000, rsPerMt: 30 });
    expect(row(c.online, 'endCut').rsPerMt).toBe(90);
    expect(row(c.online, 'chipOff').rsPerMt).toBe(30);
    expect(row(c.online, 'burningLoss').rsPerMt).toBe(300);
    expect(row(c.online, 'shortLength').rsPerMt).toBe(22.5);
    expect(row(c.online, 'missRoll').pct).toBeCloseTo(40 / 8300 * 100, 9);
    expect(c.online.totals.lossPerMt).toBe(472.5);
  });

  test('Online: power, the month\'s ₹ by production, salary here, coal not, sales commission', () => {
    expect(row(c.online, 'power')).toMatchObject({ qty: 800_000, kwhPerMt: 100, rsPerMt: 600 });
    expect(row(c.online, 'roll')).toMatchObject({ rs: 800_000, rsPerMt: 100 });
    expect(row(c.online, 'store').rsPerMt).toBe(200);
    expect(row(c.online, 'salary')).toMatchObject({ rs: 4_000_000, rsPerMt: 500 });
    expect(row(c.online, 'coal').rs).toBe(0);
    expect(row(c.online, 'salesCommission')).toMatchObject({ rate: 400, rs: 3_200_000, rsPerMt: 400 });
    // 472.5 losses + 600 power + roll 100 + store 200 + branding 50 + salary 500 + contractor 150 + loading 25 + 400.
    expect(c.online.totals.conversionPerMt).toBeCloseTo(2497.5, 9);
  });

  test('Offline: its own rates; no salary; coal, PCI and re-heating all here', () => {
    expect(row(c.offline, 'burningLoss').rsPerMt).toBe(640);
    expect(row(c.offline, 'roll').rsPerMt).toBe(100);
    expect(row(c.offline, 'salary').rs).toBe(0);
    expect(row(c.offline, 'coal').rsPerMt).toBe(500);
    expect(row(c.offline, 'pci').rsPerMt).toBe(50);
    expect(row(c.offline, 'reheating').rsPerMt).toBe(100);
    expect(row(c.offline, 'power').rsPerMt).toBe(720);
    // Losses 25 + 75 + 0 + 640 + 25 = 765; power 720; roll 100 + store 200 + branding 50 + contractor 150 + loading 25;
    // coal 500 + PCI 50 + re-heating 100; sales 400.
    expect(c.offline.totals.conversionPerMt).toBeCloseTo(765 + 720 + 525 + 650 + 400, 9);
  });

  test('Online + Offline: ₹ and MT added, ÷ all production', () => {
    expect(c.all.productionMt).toBe(10000);
    expect(c.all.billetMt).toBe(10400);
    expect(row(c.all, 'roll').rsPerMt).toBe(100);
    expect(row(c.all, 'salary').rsPerMt).toBe(400);
    expect(row(c.all, 'coal').rsPerMt).toBe(100);
    expect(row(c.all, 'power').kwhPerMt).toBe(104);
    expect(row(c.all, 'missRoll').rate).toBeCloseTo((240_000 + 50_000) / 50, 9);
    expect(c.all.totals.conversionPerMt).toBeCloseTo((2497.5 * 8000 + 3060 * 2000) / 10000, 9);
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
    expect(row(c.online, 'missRoll').rs).toBeNull();
    expect(c.all.totals.conversionPerMt).toBeNull();
  });

  test('two months added: ₹ and MT, a changed rate = ₹ ÷ MT', () => {
    const a = rmdColumns(IN, Q, 1).online;
    const b = rmdColumns({ ...IN, scrapRateOnline: 7000 }, Q, 1).online;
    const sum = addColumns([a, b], true);
    expect(sum.productionMt).toBe(16000);
    expect(row(sum, 'missRoll').rate).toBe(6500);
    expect(row(sum, 'salary').rsPerMt).toBe(500);
  });
});
