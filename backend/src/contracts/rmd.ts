/** GET /api/rmd/billets — billets into the RMD mill, per line, from the Influx counters. */
import type { Grain } from './common';

export interface RmdBilletDay {
  date: string;
  /** Billets on line 1 (M1) / line 2 (M2) in the plant day; null when the counter had no reading. */
  m1: number | null;
  m2: number | null;
  /** m1 + m2; null when neither counted. */
  totalPcs: number | null;
}

export interface RmdBilletPeriod extends Omit<RmdBilletDay, 'date'> {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  days: number;
}

export interface RmdBilletsReport {
  from: string;
  to: string;
  grain: Grain;
  influx: { connection: 'up' | 'down'; message: string };
  days: RmdBilletDay[];
  rows: RmdBilletPeriod[];
  totals: RmdBilletPeriod;
}

/** GET /api/rmd/live — the mill flow now: billets today and each running-status point. */
export type RmdZoneId = 'route' | 'finishing';

export interface RmdStationNow {
  id: string;
  zone: RmdZoneId;
  line: 1 | 2;
  label: string;
  /** Running (status 1); null when there is no reading in the last 15 min. */
  on: boolean | null;
  /** The drive's current feedback (A), live; null without a fresh reading. */
  currentA: number | null;
  /** The drive's speed feedback (RPM), live; null without a fresh reading. */
  rpm: number | null;
  at: string | null;
  fresh: boolean;
}

export interface RmdZoneNow {
  id: RmdZoneId;
  label: string;
  total: number;
  on: number;
  reporting: number;
  state: 'all-on' | 'partial' | 'all-off' | 'no-data';
  stateLabel: string;
}

export interface RmdLive {
  connection: 'up' | 'down';
  message: string;
  now: string;
  /** The RMD day running now (09:00 → 09:00 IST) and its start. */
  plantDay: string;
  plantDayStart: string;
  /** Billets since the RMD day started, M1 + M2 (sum of counter increases). */
  billetsToday: number | null;
  lastReadingAt: string | null;
  fresh: boolean;
  stations: RmdStationNow[];
  zones: RmdZoneNow[];
}

/** GET /api/rmd/stations — each point's running share per interval over the last hours. */
export interface RmdStationTrend {
  connection: 'up' | 'down';
  message: string;
  zone: RmdZoneId;
  from: string;
  to: string;
  bucketSeconds: number;
  /** Per point: [interval start ms, % of the interval running | null]. */
  series: { id: string; line: 1 | 2; label: string; points: [number, number | null][] }[];
}

/** GET /api/rmd/current — each drive's motor current (A) while running, over a period of RMD days. */
export interface RmdCurrentTrend {
  connection: 'up' | 'down';
  message: string;
  zone: RmdZoneId;
  from: string;
  to: string;
  bucketSeconds: number;
  /** Per drive: its mean over the period while running, and [interval start ms, mean A | null (not running)]. */
  series: { id: string; line: 1 | 2; label: string; meanA: number | null; points: [number, number | null][] }[];
}

export type RmdMotorMetric = 'current' | 'rpm';
/**
 * GET /api/rmd/motors — every stored reading (about every 10 s) of one drive group's motor current or RPM over the last
 * `minutes` (15 / 60 for the group; 360 for one `drive`), not averaged (the plant, 9 Dec 2026).
 */
export interface RmdMotorTrend {
  connection: 'up' | 'down';
  message: string;
  zone: RmdZoneId;
  metric: RmdMotorMetric;
  unit: 'A' | 'rpm';
  minutes: number;
  drive: string | null;
  from: string;
  to: string;
  /** The usual spacing of the stored readings, seconds (the median gap); null when too few. */
  everySeconds: number | null;
  /** Per drive: [time ms, reading] as stored, a null point where the feed stopped over a minute; the latest, lowest, highest. */
  series: { id: string; line: 1 | 2; label: string; points: [number, number | null][]; latest: [number, number] | null; min: number | null; max: number | null }[];
}

/** One period of the LSM / RMS running rate (FormRunningRateReport): production ÷ running hours. */
export interface RmdRatePeriod {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  days: number;
  /** Hours the mill was running. */
  runH: number | null;
  /** Production, MT; null with no entry. */
  productionMt: number | null;
  /** productionMt ÷ runH; null without both. */
  rateTph: number | null;
}

/**
 * GET /api/rmd/running-rate period — TPH = billet input ÷ adjusted running hours, all from the
 * ERP log sheet (the plant, 13 Nov 2026). Single-stand time sits inside the running hours and
 * counts half: adjusted = running hours − single-stand hours ÷ 2.
 */
export interface RmdTphPeriod {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  days: number;
  /** Billet input, MT (INPUT_MT); null with no entry. */
  inputMt: number | null;
  /** Running hours (ACTUAL_RUNNING_HRS), as the ERP has them; null with no entry. */
  runH: number | null;
  /** Entries with a delivery rate. */
  entries: number;
  /**
   * The ERP's DELIVERY_RATE_MTHRS (the user, 25 Nov 2026 — replaces input ÷ adjusted hours): one entry, its figure;
   * several, Σ rate × ACTUAL_RUNNING_HRS ÷ Σ ACTUAL_RUNNING_HRS — every entry as the ERP has it, none left out, so a
   * wrong one shows. Null with none.
   */
  rateTph: number | null;
}

/**
 * Which RMD rolling the ERP figures cover: Online (RO001, hot billets from the caster), Offline
 * (RO002, cold billets reheated) or both together — the log sheet head's TRAN_COLUMN_NAME1
 * (Management Dash.xlsx, 12 Nov 2026).
 */
export type RmdMode = 'all' | 'online' | 'offline';

export interface RmdRunningRateReport {
  from: string;
  to: string;
  grain: Grain;
  mode: RmdMode;
  erp: { connection: 'up' | 'down'; message: string };
  rows: RmdTphPeriod[];
  totals: RmdTphPeriod;
}

/** GET /api/rmd/production — the RMD Production Log Sheet (ERP), per date / week / month. */
export interface RmdProductionPeriod {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  days: number;
  /** Days with at least one log-sheet entry. */
  entryDays: number;
  /** ACTUAL_RUNNING_HRS, Σ over the period's entries (the user, 14 Oct 2026); null with no entry. */
  runningHrs: number | null;
  /** PRODUCT_PRIME_SLENGTH_MT (prime + short length), Σ over the period's entries; null with no entry.
   *  The production figure everything else uses. */
  productionMt: number | null;
  /** FINISH_PRODUCT_PRIME_MT (prime only) — the second daily declaration, shown beside it. */
  primeMt: number | null;
  burningLossMt: number | null;
  endCutMt: number | null;
  missRollMt: number | null;
  /** CHIP_OFF_MT — the plant's rejection. */
  chipOffMt: number | null;
  /** burning loss + end cut + miss roll + chip off. */
  lossesMt: number | null;
  /** INPUT_MT — billet input, Σ over the period's entries; null with no entry. */
  billetInputMt: number | null;
  /** billetInputMt − productionMt; null without both. */
  massDiffMt: number | null;
  /** productionMt ÷ billetInputMt × 100; null without both. */
  massYieldPct: number | null;
  /** Prime yield: primeMt (FINISH_PRODUCT_PRIME_MT) ÷ billetInputMt × 100; null without both (the user, 24 Nov 2026). */
  primeYieldPct: number | null;
  /**
   * Coal, Offline entries only (the user, 24 Nov 2026): Σ TOTAL_COAL_CONSUMPTION, MT (an entry without it:
   * COAL_CONSUMPTION_KGMT × Prime + SL ÷ 1000); null with no Offline coal in the period.
   */
  coalMt: number | null;
  /** coalMt × 1000 ÷ Σ Prime + SL of those entries, kg/MT — one entry: the ERP's COAL_CONSUMPTION_KGMT. */
  coalKgPerMt: number | null;
  /**
   * The bar size(s) rolled by the chosen rolling: finished receipts tied to its entries, miss roll left out — they add
   * up to Prime (FINISH_PRODUCT_PRIME_MT) on most entries, never to Prime + SL. Largest first.
   */
  sections?: { label: string; mt: number }[];
  /**
   * The Zoho TMT KPIs, from the ERP log sheet (the plant, 21 Nov 2026). Rolling in Casting % =
   * ROLLING_IN_TOTAL_PERCENTAGE, Rolling in Delivery % = ROLLING_IN_DELIVERY_PRCNT — each entry's
   * figure, over a period the average weighted by billet input. Null with no entry.
   */
  rollingInCastingPct: number | null;
  rollingInDeliveryPct: number | null;
  /**
   * Plant efficiency, the plant's formula (the user, 26 Nov 2026), over the dates with both a plan and an ERP entry:
   * performance = actual ÷ the dashboard's plan × 100; availability = ACTUAL_RUNNING_HRS ÷ AVAILABLE_HOURS × 100;
   * efficiency = performance × availability ÷ 100. Prime + SL and Prime each; null without a plan.
   */
  plantEfficiencyPct: number | null;
  primeEfficiencyPct: number | null;
  performancePct: number | null;
  primePerformancePct: number | null;
  availabilityPct: number | null;
  /** Σ ACTUAL_RUNNING_HRS and Σ AVAILABLE_HOURS over those dates (entries with both), hours — availability = their ratio. */
  effRunningHrs: number | null;
  availableHrs: number | null;
  /** Σ plan over those dates, MT, and how many dates. */
  planMt: number | null;
  effDays: number;
  /** Σ PRODUCTION_TARGET of the entries — what efficiency weighs by (not the plan). */
  targetMt: number | null;
  /**
   * Breakdown, the plant's sheet (the user, 25 Nov 2026): Σ of the seven ERP fields (minutes) ÷ 60, hours — the five
   * categories, the single stand and mill 1½; a negative entry (a typing slip) is left out. Null with no entry.
   */
  breakdownHrs: number | null;
  /** The balance strip (the user, 25 Nov 2026): Σ CCM_BYPASS_MT, Σ MILL_BYPASS_MT (RMD bypass), Σ FINISH_PRODUCT_SLENGTH_MT, MT. */
  ccmBypassMt: number | null;
  millBypassMt: number | null;
  shortLengthMt: number | null;
  /** Each of the seven, hours, in the sheet's order. */
  breakdown: { code: string; label: string; hrs: number }[];
}

export interface RmdProductionReport {
  from: string;
  to: string;
  grain: Grain;
  mode: RmdMode;
  erp: { connection: 'up' | 'down'; message: string; syncedAt: string | null; lastDate: string | null };
  rows: RmdProductionPeriod[];
  totals: RmdProductionPeriod;
}

/** GET /api/rmd/stock — finished stock by bar size in FGYRDP at the end of a date (ERP item ledger), every SKU of the plant's list. */
export interface RmdStockReport {
  asOf: string;
  erp: { connection: 'up' | 'down'; message: string; syncedAt: string | null; lastDate: string | null };
  /** One row per bar size, smallest first, then 'Other' (the plant's items with no bar size). Every
   *  item of the plant's list in stock is in exactly one row (largest first); items and rows at 0 are left out. */
  sizes: { key: string; label: string; sizeMm: number | null; stockMt: number; items: { code: string; name: string; stockMt: number }[];
    /** Of the row's stock, the plant's miss roll item of that size (9 Dec 2026); 0 when none. */
    missRollMt: number }[];
  /** Every row, miss roll included. */
  totalMt: number;
  /** Of which miss roll. */
  missRollMt: number;
}

/** GET /api/rmd/plan — the month-wise plan spread to days and shifts, against ERP Prime + SL. */
export interface RmdPlanDay {
  date: string;
  /** Plan for the day, MT (Prime + SL); null when the plan has no month for it. */
  planMt: number | null;
  /** Day / Night → half the day's plan each. */
  byShift: Record<string, number>;
  /** ERP Prime + SL (PRODUCT_PRIME_SLENGTH_MT) for the date; null until it is entered. */
  actualMt: number | null;
  /**
   * LSM only: the date's ERP production split between the shifts by their prime pieces (logbook
   * LSM Production Sheet); null for both when the ERP or the form has nothing for the date.
   */
  actualByShift?: Record<string, number | null>;
}

export interface RmdPlanReport {
  from: string;
  to: string;
  source: string;
  days: RmdPlanDay[];
  totals: {
    /** Σ plan over the period's planned days; null when none is planned. */
    planMt: number | null;
    /** Σ plan per shift over the planned days. */
    byShift: Record<string, number | null>;
    plannedDays: number;
    days: number;
    /** Planned days that also have ERP production — the days plan gap and compliance compare. */
    comparedDays: number;
    comparedPlanMt: number | null;
    /** ERP Prime + SL over the compared days. */
    actualMt: number | null;
    /** actualMt − comparedPlanMt: positive = ahead of plan, negative = short (the plant, 17 Oct 2026). */
    gapMt: number | null;
    /** actualMt ÷ comparedPlanMt × 100. */
    compliancePct: number | null;
    /** LSM only, per shift, over the days that have a split: output, the plan of those days, compliance. */
    shifts?: Record<string, { actualMt: number | null; comparedPlanMt: number | null; compliancePct: number | null }>;
  };
  /** LSM only: the logbook form the shift split comes from. */
  shiftSource?: { form: string; connection: 'up' | 'down'; message: string };
}

/** GET /api/rmd/asset-forms — the logbook's Mill Bearing Temperature and Oil Tank forms (tmt-mechanical). */
export interface RmdReading {
  /** e.g. "20\" R stand", "OC stand 3", "NC stand 1–2". */
  equipment: string;
  /** e.g. "Pinion gear D side", "Level", "Temperature". */
  point: string;
  value: number;
  /** The entry's Date: the day the readings are for (YYYY-MM-DD). */
  at: string;
  /** The limits in use for this reading (plant settings; oil level: % of capacity); null where none is set. */
  min: number | null;
  max: number | null;
  /** Inside the limits, below or above them; null without limits. */
  status: 'ok' | 'low' | 'high' | null;
  /** Outside: a warning, or critical when far outside (settings `critical`); null when inside or without limits. */
  severity: 'warning' | 'critical' | null;
  /** Oil tank level only: the oil in the tank, L (level × inside length × width), and the tank's capacity, L. */
  litres?: number;
  capacityL?: number;
}

export interface RmdBearingGroup {
  /** Every bearing at its form's latest entry in the period. */
  latest: RmdReading[];
  /** The hottest of those. */
  max: RmdReading | null;
  /** The hottest bearing of each entry, oldest first (by Date, then when filled); at = the Date. */
  trend: { at: string; equipment: string; maxC: number }[];
  /**
   * Every bearing of every entry in the period, oldest first (by Date, then the entry's time, then when
   * filled): the Condition trend draws all of them, not only the hottest (the user, 31 Oct 2026).
   */
  history: { at: string; time: string | null; equipment: string; point: string; value: number }[];
  /**
   * The continuous stands not running at the rolling size of their form's latest entry (the plant, 17 Dec 2026:
   * 10 mm on the Old line runs OC 1–4, so OC 5 and 6 are NA, not 0): e.g. { "OC stand 5", 10 }. Their readings
   * are in none of the figures above.
   */
  notRunning: { equipment: string; sizeMm: number; at: string }[];
  entries: number;
  /**
   * The latest Date up to `to` with a bearing reading of the group; null when none in the last six
   * months. The card shows that day when the period has none (the user, 30 Oct 2026).
   */
  lastDate: string | null;
}

export interface RmdOilGroup {
  /** Each tank's level at the latest Oil Tank Level entry in the period: value in inches, with litres and capacity. */
  level: RmdReading[];
  /** Each tank's temperature (°C) at the latest Oil Tank Temperature entry. */
  temperature: RmdReading[];
  /** The tank lowest against its capacity (litres ÷ capacity). */
  minLevel: RmdReading | null;
  /**
   * The latest Date up to `to` with a level / a temperature of one of the group's tanks; null when
   * none in the last six months. The card shows that day when the period has none (the user, 30 Oct 2026).
   */
  levelLastDate: string | null;
  temperatureLastDate: string | null;
}

export interface RmdAssetForms {
  from: string;
  to: string;
  logbook: { connection: 'up' | 'down'; message: string };
  bearing: { roughing: RmdBearingGroup; route: RmdBearingGroup };
  oil: { roughing: RmdOilGroup; route: RmdOilGroup };
}

/** GET /api/rmd/condition — Condition Analytics mimic: each drive's current and speed while running, over a period. */
export interface RmdConditionDrive {
  id: string;
  line: 1 | 2;
  label: string;
  /** Mean current (A) / speed (RPM) while running (its running status 1); null when it never ran. */
  meanA: number | null;
  meanRpm: number | null;
}
export interface RmdConditionGroup {
  drives: RmdConditionDrive[];
  /** Drives that ran in the period. */
  ran: number;
  /** Mean current of the drives that ran (each drive weighs the same), A. */
  meanA: number | null;
  /** Mean speed of the drives that ran, per line (the lines read on different scales), RPM. */
  meanRpmByLine: Record<string, number | null>;
}
export interface RmdConditionReport {
  from: string;
  to: string;
  historian: { connection: 'up' | 'down'; message: string };
  /** CR Mill1/2 · M1 S1–S8, M2 S1–S6. */
  stands: RmdConditionGroup;
  finishing: RmdConditionGroup;
}

/** One trend bucket of the mill speeds: the mean reading of each mill, m/s. */
export interface RmdMillSpeedPoint {
  t: string;
  mill1: number | null;
  mill2: number | null;
}

/** Mill MPS (CR Mill1/2 · General · MILL1_MPS, MILL2_MPS), m/s, over a period of RMD days. */
export interface RmdMillSpeedReport {
  from: string;
  to: string;
  historian: { connection: 'up' | 'down'; message: string };
  /** The last reading of the period (now, for a period that includes today). */
  latest: { mill1: number | null; mill2: number | null; at: string | null };
  trend: RmdMillSpeedPoint[];
  bucketMinutes: number;
}

/** One CCM lollipop sample from the SMS form, for RMD. */
export interface RmdChemSample {
  date: string;
  time: string | null;
  furnace: string;
  ccm: string;
  section: string;
  /** % C, Mn, S, P, Si. */
  c: number | null;
  mn: number | null;
  s: number | null;
  p: number | null;
  si: number | null;
}

/** Chemical composition: SMS → CCM Lolipop Sample, entries for RMD in the period. */
export interface RmdChemistryReport {
  from: string;
  to: string;
  form: string;
  logbook: { connection: 'up' | 'down'; message: string };
  /** The latest sample of the period. */
  latest: RmdChemSample | null;
  /** Every sample of the period, newest first. */
  samples: RmdChemSample[];
  /**
   * The latest date up to `to` with an RMD sample analysed (any of C, Mn, S, P, Si) (the form's Date); null when none in the last six
   * months. The card shows that day when the period has none (the user, 30 Oct 2026).
   */
  lastDate: string | null;
}
