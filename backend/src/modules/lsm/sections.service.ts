/**
 * LSM sections rolled (the user, 14 Dec 2026: "showing the section part"), from the logbook's LSM Production Sheet:
 * each entry is one run with its Date, DAY / NIGHT shift, Section (a dropdown: MC125X65, A65X65X6 …) and Billet Size
 * (110X110MM, 125X125MM). The sheet is filled after the run — a median of about a day later (seen 14 Dec 2026) — so
 * this is the last section ENTERED, never the one rolling now (understood by the user).
 *
 * Within a date the runs are ordered by their start time on the LSM mill day (09:00 → 09:00 IST: the form stamps the
 * times with the day it was filled, so only the clock is used, as the running rate does). Entries of the same shift
 * back to back with the same section and billet are one run. An entry with no section, or remarked "test", is left out.
 * Sections are named as Finished stock by size names them: MC125X65 → MC 125×65, A65X65X6 → A 65×65×6.
 */
import type { Env } from '../../config/env';
import type { LsmSectionRun, LsmSectionsReport } from '../../contracts';
import { fetchFormEntries, type InsightEntry } from '../../integrations/logbook/client';
import { MSG } from '../../shared/messages';
import { RMD_SHIFTS } from '../rmd/plan.service';
import { LSM_SHEET_FORM } from './plan.service';

const DAY_START_MIN = 9 * 60;
/** "Last section rolled" looks this far back before the period for its last entry. */
const LOOK_BACK_MS = 31 * 86_400_000;

/** "MC125X65" → "MC 125×65", "A65X65X6" → "A 65×65×6"; anything else as typed. */
export const sectionName = (raw: string) => {
  const m = /^\s*([A-Za-z]+)\s*(\d[\dxX.\s]*)\s*$/.exec(raw);
  return m ? `${m[1].toUpperCase()} ${m[2].replace(/\s+/g, '').replace(/[xX]/g, '×')}` : raw.trim();
};
/** "110X110MM" → "110×110 mm"; anything else as typed; null when empty. */
export const billetName = (raw: string) => {
  const t = raw.trim();
  if (!t) return null;
  const m = /^(\d+)\s*[xX×]\s*(\d+)\s*(mm)?$/i.exec(t);
  return m ? `${m[1]}×${m[2]} mm` : t;
};
/** The start time's place on the mill day, in minutes after 09:00; null when unreadable. */
const offsetOf = (v: unknown): number | null => {
  const m = /(?:T|^)(\d{1,2}):(\d{2})/.exec(String(v ?? ''));
  return m ? (Number(m[1]) * 60 + Number(m[2]) - DAY_START_MIN + 1440) % 1440 : null;
};

/** Every run in the entries, oldest first. */
export function sectionRuns(entries: InsightEntry[]): LsmSectionRun[] {
  const rows = entries.flatMap((e, i) => {
    const res = e.result ?? {};
    if (/\btest\b/i.test(String(res['remarks'] ?? ''))) return [];
    const date = String(res['date'] ?? '').slice(0, 10);
    const raw = String(res['section'] ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !raw) return [];
    const shift = RMD_SHIFTS.find((s) => s.toUpperCase() === String(res['shift'] ?? '').trim().toUpperCase()) ?? null;
    return [{ date, shift, section: sectionName(raw), billet: billetName(String(res['billet-size'] ?? '')), at: offsetOf(res['start-time']) ?? 1440, i }];
  });
  // Date, then the start on the mill day; entries with no time keep their filed order at the end of their date.
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at || a.i - b.i);
  const runs: LsmSectionRun[] = [];
  for (const r of rows) {
    const p = runs[runs.length - 1];
    if (p && p.date === r.date && p.shift === r.shift && p.section === r.section && p.billet === r.billet) continue;
    runs.push({ date: r.date, shift: r.shift, section: r.section, billet: r.billet });
  }
  return runs;
}

export async function lsmSections(env: Env, from: string, to: string): Promise<LsmSectionsReport> {
  const read = await fetchFormEntries(LSM_SHEET_FORM, Date.parse(`${from}T00:00:00+05:30`) - LOOK_BACK_MS, env);
  if (!read.ok) return { from, to, logbook: { connection: 'down', message: read.message }, last: null, runs: [] };
  const upTo = sectionRuns(read.rows).filter((r) => r.date <= to);
  return {
    from, to,
    logbook: { connection: 'up', message: MSG.LOGBOOK_UP },
    last: upTo[upTo.length - 1] ?? null,
    runs: upTo.filter((r) => r.date >= from).reverse(),
  };
}
