/**
 * Report Builder: what belongs to each mill (docs/REPORT_BUILDER_PLAN.md §3–4).
 *
 *   Day and shifts  as the dashboard (frontend/src/lib/plantDay.ts DAY_START_HOUR): each mill runs two
 *                   12-hour shifts from its day start — HSM 08:00, RMD and LSM 09:00, RMS 09:30 (the user,
 *                   12 Dec 2026: "take the same shift timing as it is on our dashboard").
 *   Influx          the mill's measurement on the plant historian; LSM and RMS publish none.
 *   Forms           logbook form tags by prefix, as the plant files them (scanned 12 Dec 2026). "quality-reports/"
 *                   (no mill in its name) is LSM's, beside "electrical-logbook/" — RMS's forms all carry "rms-".
 *                   Dashboard-only tags (ca-inputs/…, rolling-mill-…) belong to no report.
 *   Rolling         HSM and RMD split their ERP log sheet into Online and Offline; LSM and RMS do not.
 */
import type { MillId } from '../auth/access';

export type ReportMill = MillId;

export interface ShiftDef { k: string; label: string; s: string; e: string }

export interface MillDef {
  id: ReportMill;
  /** Upper-case id: the builder's "line" for this mill's sources and reports. */
  line: string;
  label: string;
  /** IST hour the plant day starts; 9.5 = 09:30. */
  dayStartHour: number;
  measurement: string | null;
  formPrefixes: string[];
  /** The ERP log sheet carries an Online / Offline split. */
  rolling: boolean;
}

export const REPORT_MILLS: Record<ReportMill, MillDef> = {
  hsm: {
    id: 'hsm', line: 'HSM', label: 'HSM · Hot Strip Mill', dayStartHour: 8, measurement: 'HSM', rolling: true,
    formPrefixes: ['hsm-', 'electrical-hsm/', 'quality-report-hsm/', 'production-plan/hsm-rolling-plan', 'ccm/hsm'],
  },
  rmd: {
    id: 'rmd', line: 'RMD', label: 'RMD · TMT Rolling Mill', dayStartHour: 9, measurement: 'TMT-RMD', rolling: true,
    formPrefixes: ['tmt-', 'production-plan/rmd-rolling-plan', 'ccm/rmd'],
  },
  lsm: {
    id: 'lsm', line: 'LSM', label: 'LSM · Light Structure Mill', dayStartHour: 9, measurement: null, rolling: false,
    formPrefixes: ['lsm-', 'electrical-logbook/', 'quality-reports/', 'production-plan/lsm-rolling-plan', 'ccm/lsm'],
  },
  rms: {
    id: 'rms', line: 'RMS', label: 'RMS · Rolling Mill Structure', dayStartHour: 9.5, measurement: null, rolling: false,
    formPrefixes: ['rms-', 'production-plan/rms-rolling-plan', 'ccm/rms'],
  },
};

export const isReportMill = (v: unknown): v is ReportMill => typeof v === 'string' && v in REPORT_MILLS;

/** "09:30" from 9.5. */
export const hhmm = (hour: number) => {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const m = Math.round((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

/** The dashboard's two shifts: Day from the day start, Night twelve hours later. */
export const shiftsOf = (m: ReportMill): ShiftDef[] => {
  const h = REPORT_MILLS[m].dayStartHour;
  return [
    { k: 'Day', label: 'Day shift', s: hhmm(h), e: hhmm(h + 12) },
    { k: 'Night', label: 'Night shift', s: hhmm(h + 12), e: hhmm(h) },
  ];
};

/** The mill a logbook form tag belongs to; null for a tag no mill's report reads. */
export function millOfForm(tag: string): ReportMill | null {
  for (const m of Object.values(REPORT_MILLS)) if (m.formPrefixes.some((p) => tag.startsWith(p))) return m.id;
  return null;
}

const IST_MS = 330 * 60_000;
const H_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Epoch ms of the mill's day start on plant date `d` (YYYY-MM-DD). */
export const dayStartMs = (m: ReportMill, d: string) => Date.parse(`${d}T00:00:00Z`) - IST_MS + REPORT_MILLS[m].dayStartHour * H_MS;

/** The plant date an instant falls in, for this mill. */
export const plantDateOf = (m: ReportMill, ms: number) => new Date(ms + IST_MS - REPORT_MILLS[m].dayStartHour * H_MS).toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/**
 * The whole plant days a window covers, or null when it does not start and end on day boundaries (a shift, an hour)
 * — a source with one figure a day (ERP, dashboard KPIs) has nothing to say for part of a day.
 */
export function wholeDays(m: ReportMill, fromMs: number, toMs: number): { from: string; to: string } | null {
  const from = plantDateOf(m, fromMs);
  const toExcl = plantDateOf(m, toMs);
  if (dayStartMs(m, from) !== fromMs || dayStartMs(m, toExcl) !== toMs || toExcl <= from) return null;
  return { from, to: addDays(toExcl, -1) };
}
