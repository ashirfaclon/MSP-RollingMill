/**
 * HSM Asset Health's power pack and pump house cards (the user, 7 Dec 2026), from two daily logbook forms built from
 * the plant's sheet (docs/plant-sheets/PENDING HSM.xlsx — MEDIA CHECKLIST, PUMP HOUSE CHECK LIST; form spec docs/plant-sheets/
 * HSM Hydraulics Form Spec.xlsx):
 *   HSM Mechanical → Media System Daily Checklist — six hydraulic power packs, each "<pack> Tank Oil Level (%)",
 *     "<pack> Oil Temperature (°C)", "<pack> System Pressure (bar)", "<pack> Remark"; Checked By.
 *   HSM Mechanical → Pump House Checklist — "Pump <n> Pressure (bar)" for pumps 1–12; Remarks, Checked By, HOD.
 *     Pumps 1, 2, 3, 8, 9, 10 feed the mill (the sheet's SUM, "shows on asset health"); 4, 5, 6, 7, 11, 12 the
 *     cooling tower ("only fill for record").
 * The logbook sends the fields under their names as typed ("Roughing HP Tank Oil Level (%)", "Date" — seen in the
 * first entries, 7 Dec 2026). Fields are found by name with case, spaces, signs and the unit left out, so a unit
 * written differently, or a slugged name, still reads.
 * The cards (agreed with the user): lowest tank oil level, highest oil temperature, lowest system pressure — each at
 * the power packs' latest readings of the period — and the mill pumps' sum of the period's latest entry. No limits
 * or alerts yet (the user). An entry with "test" in a remark or Checked By is left out. Read fresh from the logbook.
 */
import type { Env } from '../../config/env';
import type { HsmHydraulicsReport, HsmLatestPack, HsmMediaEntry, HsmPowerPack, HsmPumpEntry } from '../../contracts';
import { fetchFormEntries, num, type InsightEntry } from '../../integrations/logbook/client';
import { MSG } from '../../shared/messages';

export const MEDIA_FORM = 'hsm-mechanical/media-system-daily-checklist';
export const PUMP_FORM = 'hsm-mechanical/pump-house-checklist';
const LOOK_BACK_MS = 31 * 86_400_000;
const LAST_ENTRY_LOOK_BACK_MS = 183 * 86_400_000;

/** The power packs in the sheet's order, and the drive group each serves. */
export const PACKS: { pack: string; group: HsmPowerPack['group'] }[] = [
  { pack: 'Roughing HP', group: 'roughing' },
  { pack: 'Roughing LP', group: 'roughing' },
  { pack: 'Vertical Edger', group: 'roughing' },
  { pack: 'Finishing LP', group: 'finishing' },
  { pack: 'Finishing HP 1', group: 'finishing' },
  { pack: 'Finishing HP 2', group: 'finishing' },
];
/** The pumps in the sheet's order: the mill's six first, then the cooling tower's. */
export const PUMPS: { pump: number; toMill: boolean }[] = [
  ...[1, 2, 3, 8, 9, 10].map((pump) => ({ pump, toMill: true })),
  ...[4, 5, 6, 7, 11, 12].map((pump) => ({ pump, toMill: false })),
];

/** A field name with case, spaces, signs and units dropped: "Roughing HP Tank Oil Level (%)" → "roughinghptankoillevel". */
export const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The value of the field whose name starts with `stem` (bare) — a filled one before a blank one. */
export function field(res: Record<string, unknown>, stem: string): unknown {
  const want = bare(stem);
  let blank: unknown = undefined;
  for (const [k, v] of Object.entries(res)) {
    if (!bare(k).startsWith(want)) continue;
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    blank ??= v;
  }
  return blank;
}
export const text = (v: unknown) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
export const isTest = (...vals: (string | null)[]) => vals.some((v) => v !== null && /\btest\b/i.test(v));

export function toMediaEntry(r: InsightEntry): HsmMediaEntry | null {
  const res = r.result ?? {};
  const date = String(field(res, 'date') ?? '').slice(0, 10);
  if (!date) return null;
  const packs = PACKS.map((p) => ({
    ...p,
    levelPct: num(field(res, `${p.pack} tank oil level`)),
    tempC: num(field(res, `${p.pack} oil temperature`)),
    pressureBar: num(field(res, `${p.pack} system pressure`)),
    remark: text(field(res, `${p.pack} remark`)),
  }));
  const checkedBy = text(field(res, 'checked by'));
  if (isTest(checkedBy, ...packs.map((p) => p.remark))) return null;
  return { date, checkedBy, packs };
}

export function toPumpEntry(r: InsightEntry): HsmPumpEntry | null {
  const res = r.result ?? {};
  const date = String(field(res, 'date') ?? '').slice(0, 10);
  if (!date) return null;
  const checkedBy = text(field(res, 'checked by'));
  const remarks = text(field(res, 'remarks'));
  if (isTest(checkedBy, remarks)) return null;
  const pumps = PUMPS.map((p) => ({ ...p, bar: num(field(res, `pump ${p.pump} pressure`)) }));
  const mill = pumps.filter((p) => p.toMill && p.bar !== null);
  return {
    date, checkedBy, remarks, pumps,
    millSumBar: mill.length ? Math.round(mill.reduce((a, p) => a + p.bar!, 0) * 100) / 100 : null,
    millFilled: mill.length,
  };
}

const packRead = (p: HsmPowerPack) => p.levelPct !== null || p.tempC !== null || p.pressureBar !== null;
const byDate = <T extends { date: string }>(a: T, b: T) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** Each power pack's latest reading among `entries` (oldest first). */
export function latestPacks(entries: HsmMediaEntry[]): HsmLatestPack[] {
  const latest = new Map<string, HsmLatestPack>();
  for (const e of entries) for (const p of e.packs) if (packRead(p)) latest.set(p.pack, { ...p, date: e.date });
  const order = (pack: string) => PACKS.findIndex((x) => x.pack === pack);
  return [...latest.values()].sort((a, b) => order(a.pack) - order(b.pack));
}

const lastWith = <T extends { date: string }>(entries: T[], to: string, has: (e: T) => boolean) =>
  entries.filter((e) => e.date <= to && has(e)).reduce<string | null>((a, e) => (a === null || e.date > a ? e.date : a), null);
const mediaHas = (e: HsmMediaEntry) => e.packs.some(packRead);
const pumpHas = (e: HsmPumpEntry) => e.pumps.some((p) => p.bar !== null);

export async function hsmHydraulics(env: Env, from: string, to: string): Promise<HsmHydraulicsReport> {
  const startMs = Date.parse(`${from}T00:00:00+05:30`);
  const media = (rows: InsightEntry[]) => rows.map(toMediaEntry).filter((e): e is HsmMediaEntry => e !== null);
  const pumps = (rows: InsightEntry[]) => rows.map(toPumpEntry).filter((e): e is HsmPumpEntry => e !== null);
  const [mRead, pRead] = await Promise.all([
    fetchFormEntries(MEDIA_FORM, startMs - LOOK_BACK_MS, env),
    fetchFormEntries(PUMP_FORM, startMs - LOOK_BACK_MS, env),
  ]);
  const mAll = mRead.ok ? media(mRead.rows) : [];
  const pAll = pRead.ok ? pumps(pRead.rows) : [];
  const mediaEntries = mAll.filter((e) => e.date >= from && e.date <= to).sort(byDate);
  const pumpEntries = pAll.filter((e) => e.date >= from && e.date <= to).sort(byDate);

  // Nothing in the last month: look back six months for the last entry the card can point to.
  let lastDate = lastWith(mAll, to, mediaHas);
  let lastPumpDate = lastWith(pAll, to, pumpHas);
  if ((lastDate === null && mRead.ok) || (lastPumpDate === null && pRead.ok)) {
    const since = startMs - LAST_ENTRY_LOOK_BACK_MS;
    const [mOld, pOld] = await Promise.all([
      lastDate === null && mRead.ok ? fetchFormEntries(MEDIA_FORM, since, env).catch(() => null) : null,
      lastPumpDate === null && pRead.ok ? fetchFormEntries(PUMP_FORM, since, env).catch(() => null) : null,
    ]);
    if (mOld?.ok) lastDate = lastWith(media(mOld.rows), to, mediaHas);
    if (pOld?.ok) lastPumpDate = lastWith(pumps(pOld.rows), to, pumpHas);
  }

  const withMill = pumpEntries.filter((e) => e.millFilled > 0);
  const down = !mRead.ok ? mRead : !pRead.ok ? pRead : null;
  return {
    from, to, forms: { media: MEDIA_FORM, pumps: PUMP_FORM },
    logbook: { connection: down ? 'down' : 'up', message: down && !down.ok ? down.message : MSG.LOGBOOK_UP },
    latestPacks: latestPacks(mediaEntries),
    mediaEntries,
    latestPumps: withMill.length ? withMill[withMill.length - 1]! : null,
    pumpEntries,
    lastDate,
    lastPumpDate,
  };
}
