/**
 * HSM delay hours by department (the user, 9 Dec 2026). The ERP log sheet gives one delay figure a day (DELAY_HRS — the
 * Breakdown card); the plant fills a daily checklist splitting it by department: Electrical, Mechanical, Operation,
 * and Others (added to the form by the user, 9 Dec 2026 — anything from outside the mill). Form spec:
 * docs/plant-sheets/HSM Delay Hours Form Spec.xlsx — fields "Date", "Electrical Delay (hrs)", "Mechanical Delay (hrs)",
 * "Operation Delay (hrs)", "Other Delay (hrs)", "Remarks", "Filled By". The Breakdown drill-down shows the split beside the ERP total, and
 * what the checklist does not cover as "Not split yet". Fields are found by name (case, spaces, signs and units left
 * out), as the hydraulics checklists. One entry per date — a second one for the same date (a correction) replaces it.
 * An entry with "test" in Remarks or Filled By is left out. No alerts (the user). Read fresh from the logbook.
 */
import type { Env } from '../../config/env';
import type { HsmDelayDay, HsmDelaysReport } from '../../contracts';
import { fetchFormEntries, num, type InsightEntry } from '../../integrations/logbook/client';
import { MSG } from '../../shared/messages';
import { field, isTest, text } from './hydraulics.service';

export const DELAYS_DEPT_FORM = 'hsm-checklists/hsm-delay-hours-department-wise';
const LOOK_BACK_MS = 7 * 86_400_000;

/** The departments in the form's order. */
export const DEPARTMENTS = [
  { key: 'electricalHrs', name: 'Electrical', stem: 'electrical delay' },
  { key: 'mechanicalHrs', name: 'Mechanical', stem: 'mechanical delay' },
  { key: 'operationHrs', name: 'Operation', stem: 'operation delay' },
  { key: 'otherHrs', name: 'Others', stem: 'other delay' },
] as const;

export function toDelayDay(r: InsightEntry): HsmDelayDay | null {
  const res = r.result ?? {};
  const date = String(field(res, 'date') ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const remarks = text(field(res, 'remarks'));
  const filledBy = text(field(res, 'filled by'));
  if (isTest(remarks, filledBy)) return null;
  return {
    date,
    electricalHrs: num(field(res, 'electrical delay')),
    mechanicalHrs: num(field(res, 'mechanical delay')),
    operationHrs: num(field(res, 'operation delay')),
    otherHrs: num(field(res, 'other delay')),
    remarks, filledBy,
  };
}

/** One day per date, the latest filed (entries newest first or not — by createdAt), oldest date first. */
export function delayDays(rows: InsightEntry[]): HsmDelayDay[] {
  const byDate = new Map<string, { day: HsmDelayDay; at: number }>();
  for (const r of rows) {
    const day = toDelayDay(r);
    if (!day) continue;
    const at = Date.parse(String(r.createdAt ?? r.invocationTime ?? '')) || 0;
    const had = byDate.get(day.date);
    if (!had || at >= had.at) byDate.set(day.date, { day, at });
  }
  return [...byDate.values()].map((x) => x.day).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export async function hsmDelays(env: Env, from: string, to: string): Promise<HsmDelaysReport> {
  // Entries are dated by the form's Date; one filed a few days late still counts.
  const read = await fetchFormEntries(DELAYS_DEPT_FORM, Date.parse(`${from}T00:00:00+05:30`) - LOOK_BACK_MS, env);
  const days = read.ok ? delayDays(read.rows).filter((d) => d.date >= from && d.date <= to) : [];
  return {
    from, to, form: DELAYS_DEPT_FORM,
    logbook: { connection: read.ok ? 'up' : 'down', message: read.ok ? MSG.LOGBOOK_UP : read.message },
    days,
  };
}
