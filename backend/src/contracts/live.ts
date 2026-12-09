/** GET /api/hsm/live and /api/hsm/stands — the plant historian, now and as a trend. */
import type { Grain, StandGroup } from './common';

export interface StandNow {
  id: string;
  group: StandGroup;
  /** Drive on (On_Off = 1); null when there is no fresh reading. */
  on: boolean | null;
  currentA: number | null;
  rpm: number | null;
  forceT: number | null;
  at: string | null;
  fresh: boolean;
}

export interface GroupNow {
  id: StandGroup;
  label: string;
  total: number;
  /** Stands with a fresh reading and the drive on. */
  on: number;
  /** Stands with a fresh reading at all. */
  reporting: number;
  state: 'all-on' | 'partial' | 'all-off' | 'no-data';
  stateLabel: string;
}

export interface HsmLive {
  connection: 'up' | 'down';
  message: string;
  now: string;
  plantDay: string;
  plantDayStart: string;
  /** Billets discharged since the plant day started (sum of counter increases). */
  billetsToday: number | null;
  millSpeed: number | null;
  lastReadingAt: string | null;
  fresh: boolean;
  stands: StandNow[];
  groups: GroupNow[];
}

export type StandMetric = 'current' | 'rpm' | 'force' | 'onOff';

export interface StandTrend {
  connection: 'up' | 'down';
  message: string;
  group: StandGroup;
  metric: StandMetric;
  unit: string;
  from: string;
  to: string;
  bucketSeconds: number;
  /** One series per stand: [epoch ms, interval mean] — null where the stand did not report. */
  series: { id: string; field: string; points: [number, number | null][] }[];
  /** Roughing mill speed on the same time base, for context. */
  speed: [number, number | null][];
}

/** GET /api/hsm/electrical-delays — the logbook's Electrical Delays form, faults only. */
export interface ElectricalDelay {
  date: string;
  shift: string;
  section: string;
  timeFrom: string | null;
  timeTo: string | null;
  /** From the form's duration (HH:MM:SS); null when not filled. */
  minutes: number | null;
  details: string;
  /** Stands the fault names, e.g. ["F1", "F2", "F5"]. */
  stands: string[];
  /** roughing (R stands), finishing (F stands), both, or null when it names none. */
  group: 'roughing' | 'finishing' | 'both' | null;
}

export interface DelayTotals { faults: number; minutes: number; mttrMin: number | null }

export interface ElectricalDelaysReport {
  from: string;
  to: string;
  form: string;
  logbook: { connection: 'up' | 'down'; message: string };
  /** Newest first. */
  delays: ElectricalDelay[];
  totals: { all: DelayTotals; roughing: DelayTotals; finishing: DelayTotals };
}

/** GET /api/hsm/mill-load — the logbook's Mill Load Log Sheet: one reading per stand. */
export interface HsmMillLoadEntry {
  /** The form's Date (the day the reading is for) and its time. */
  date: string;
  time: string | null;
  shift: string;
  /** "RM 4", "FM 2" … as normalised from the form's stand name. */
  stand: string;
  group: 'roughing' | 'finishing' | null;
  /** Load in amp. */
  loadA: number | null;
  /** DC motor drive-end / non-drive-end temperature, °C. */
  deTempC: number | null;
  ndeTempC: number | null;
}
export interface HsmMillLoadReport {
  from: string;
  to: string;
  form: string;
  logbook: { connection: 'up' | 'down'; message: string };
  /** Each stand's latest reading of the period. */
  latest: HsmMillLoadEntry[];
  /** Every reading of the period, oldest first. */
  entries: HsmMillLoadEntry[];
  /**
   * The latest date up to `to` with a load or motor temperature reading (the form's Date); null when none in the last six
   * months. The card shows that day when the period has none (the user, 30 Oct 2026).
   */
  lastDate: string | null;
}

/**
 * GET /api/hsm/bearing-temp — the logbook's HSM Mechanical → Bearing Temperature Details (the user, 25 Nov 2026):
 * one entry per round, every stand's reduction-cum-pinion gearbox bearings (D / ND side) and the four
 * lubrication tanks' oil.
 */
export interface HsmGearBearing {
  /** "RM 1" … "RM 5", "VE 1 · N-OS", "VE 1 · OS", "FM 1" … "FM 6". */
  unit: string;
  group: 'roughing' | 'finishing';
  /** D side / ND side, °C. */
  dC: number | null;
  ndC: number | null;
}
export interface HsmOilTank {
  /** 1–4. */
  tank: number;
  /** The stands it lubricates, as the form names them: "R1 & R2" … */
  stands: string;
  group: 'roughing' | 'finishing';
  tempC: number | null;
}
export interface HsmBearingEntry {
  /** The form's Date and time. */
  date: string;
  time: string | null;
  shift: string;
  /** The section rolling, as filled ("190 MM"); null when blank. */
  section: string | null;
  bearings: HsmGearBearing[];
  tanks: HsmOilTank[];
}
/** A unit's or tank's latest reading of the period, with when it was taken. */
export type HsmLatestBearing = HsmGearBearing & { date: string; time: string | null; shift: string; section: string | null };
export type HsmLatestTank = HsmOilTank & { date: string; time: string | null; shift: string; section: string | null };
export interface HsmBearingReport {
  from: string;
  to: string;
  form: string;
  logbook: { connection: 'up' | 'down'; message: string };
  /** Each bearing unit's / tank's latest reading in the period (only those with one). */
  latestBearings: HsmLatestBearing[];
  latestTanks: HsmLatestTank[];
  /** Every entry of the period, oldest first. */
  entries: HsmBearingEntry[];
  /** The latest date up to `to` with a reading; null when none in the last six months. */
  lastDate: string | null;
}

/**
 * GET /api/hsm/hydraulics — HSM Asset Health's power pack and pump house cards (the user, 7 Dec 2026), from two
 * daily logbook forms built from the plant's sheet (PENDING HSM.xlsx):
 *   HSM Mechanical → Media System Daily Checklist (MSP/HSM/MECH/02): six hydraulic power packs, each tank oil
 *     level %, oil temperature °C, system pressure bar, remark;
 *   HSM Mechanical → Pump House Checklist: twelve pumps' pressure, bar (0–4) — pumps 1, 2, 3, 8, 9, 10 feed the
 *     mill and are summed; 4, 5, 6, 7, 11, 12 feed the cooling tower, recorded only.
 */
export interface HsmPowerPack {
  /** As the plant's sheet names it: "Roughing HP", "Vertical edger", "Finishing HP 1" … */
  pack: string;
  group: 'roughing' | 'finishing';
  levelPct: number | null;
  tempC: number | null;
  pressureBar: number | null;
  remark: string | null;
}
export interface HsmMediaEntry {
  date: string;
  checkedBy: string | null;
  packs: HsmPowerPack[];
}
/** A power pack's latest reading of the period, with its date. */
export type HsmLatestPack = HsmPowerPack & { date: string };
export interface HsmPump {
  /** The pump's number on the sheet (1–12). */
  pump: number;
  /** Feeds the mill (counts in the sum) — else the cooling tower (recorded only). */
  toMill: boolean;
  bar: number | null;
}
export interface HsmPumpEntry {
  date: string;
  checkedBy: string | null;
  remarks: string | null;
  pumps: HsmPump[];
  /** Σ of the mill pumps' pressure filled in this entry; null when none is filled. */
  millSumBar: number | null;
  /** How many of the six mill pumps are filled. */
  millFilled: number;
}
export interface HsmHydraulicsReport {
  from: string;
  to: string;
  forms: { media: string; pumps: string };
  logbook: { connection: 'up' | 'down'; message: string };
  /** Each power pack's latest reading in the period (only those with one), in the sheet's order. */
  latestPacks: HsmLatestPack[];
  /** Every entry of the period, oldest first. */
  mediaEntries: HsmMediaEntry[];
  /** The period's latest pump house entry with a mill pump filled; null when none. */
  latestPumps: HsmPumpEntry | null;
  pumpEntries: HsmPumpEntry[];
  /** The latest date up to `to` with a reading in each form; null when none in the last six months. */
  lastDate: string | null;
  lastPumpDate: string | null;
}

/**
 * GET /api/hsm/heater-power — the logbook's Electrical HSM → Billet Heater Performance & Mill Power (the user,
 * 25 Nov 2026): one entry a day, three blocks of MT / kWh / kWh per MT.
 */
export interface HsmHeaterPowerPeriod {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  days: number;
  /** Days with an entry. */
  entryDays: number;
  /** Hot billets — running with the billet heater. */
  hotBilletMt: number | null;
  hotBilletKwh: number | null;
  hotBilletKwhPerMt: number | null;
  /** Cold billets. */
  coldBilletMt: number | null;
  coldBilletKwh: number | null;
  coldBilletKwhPerMt: number | null;
  /** The mill. */
  millPowerMt: number | null;
  millPowerKwh: number | null;
  millPowerKwhPerMt: number | null;
}
export interface HsmHeaterPowerReport {
  from: string;
  to: string;
  grain: Grain;
  form: string;
  logbook: { connection: 'up' | 'down'; message: string };
  rows: HsmHeaterPowerPeriod[];
  totals: HsmHeaterPowerPeriod;
  /** The latest date up to `to` with an entry; null when none in the last six months. */
  lastDate: string | null;
}

/** One day of the HSM delay-hours checklist (department-wise; the user, 9 Dec 2026). Hours; null = left blank. */
export interface HsmDelayDay {
  date: string;
  electricalHrs: number | null;
  mechanicalHrs: number | null;
  operationHrs: number | null;
  /** "Other Delay (hrs)" — added to the form 9 Dec 2026; null in entries filed before it. */
  otherHrs: number | null;
  remarks: string | null;
  filledBy: string | null;
}

/** GET /api/hsm/delays — the checklist's days in the range, oldest first (one per date: the latest filed). */
export interface HsmDelaysReport {
  from: string;
  to: string;
  form: string;
  logbook: { connection: 'up' | 'down'; message: string };
  days: HsmDelayDay[];
}
