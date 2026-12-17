/**
 * RMD asset-health readings from the IOsense logbook, "Rolling Mill Division (TMT) → Mechanical"
 * (RMD FACLON persona - 3, confirmed by the user 15 Oct 2026):
 *   Mill Bearing Temperature  tmt-mechanical/20-inch-r-stand, 16-inch-r-stand, intermill,
 *                             old-continuous-stand (OC 1–6), new-continuous-stand (NC 1–8), °C;
 *                             filled twice a day;
 *   Oil Tank                  tmt-mechanical/oil-tank-level (inches, every 15 days) and
 *                             oil-tank-temperature (°C, twice a day), one value per tank. The level
 *                             is shown in litres (the client, 16 Oct 2026), from each tank's size.
 * Groups (the user): roughing = 20" and 16" R stands; route / diverter = intermill, NC stands
 * (line 1) and OC stands (line 2). An entry remarked "test" is left out.
 * Continuous stands by rolling size (the plant, 17 Dec 2026): only stands 1 … n of a line run at a size
 * (config/equipment.ts RMD_STANDS_BY_SIZE — Old Continuous reads its "Size 1", New Continuous its "Size 2").
 * The others are not running: their readings (the operators type 0) are not readings — not shown, not in
 * the hottest, the trend or the alerts; the stand shows NA ("not running at 10 mm").
 * Each form has two dates (the user, 16 Oct 2026): "Date" is the day the readings are for — it
 * places the entry; "Time" is when the form was filled — it only orders two entries of one day.
 *
 * Limits: the plant settings in use (modules/settings — the plant's 16 Oct 2026 figures by default:
 * bearings 45–65 °C, flywheel 45–80 °C, oil tank temperature 45–65 °C; oil tank level a placeholder
 * minimum, % of capacity). A reading outside them is "low" or "high", a warning or critical.
 *
 * Each request reads the forms fresh from the logbook (one call per form, shared for 30 s), so
 * an entry deleted or corrected there is gone or changed on the next refresh. Entries are typed
 * late, so the read takes everything submitted from a month before the period.
 */
import type { Env } from '../../config/env';
import { RMD_OIL_TANK_DEFAULTS, RMD_STANDS_BY_SIZE } from '../../config/equipment';
import { capacityL, rmdTankSizes, type TankSize } from '../forms-db/equipment.store';
import { judge, limitsInUse, limitsOf } from '../settings/settings.store';
import type { LimitSetting } from '../../contracts';
import type { RmdAssetForms, RmdBearingGroup, RmdOilGroup, RmdReading } from '../../contracts';
import { fetchFormsEntries, num, type InsightEntry } from '../../integrations/logbook/client';
import { MSG } from '../../shared/messages';

export type AssetGroup = 'roughing' | 'route';
const DAY_MS = 86_400_000;
const LOOK_BACK_MS = 31 * DAY_MS;
/** How far back to look for the last entry when the period and its month before have none. */
const LAST_ENTRY_LOOK_BACK_MS = 183 * DAY_MS;
const PREFIX = 'tmt-mechanical/';

/** Bearing forms → equipment, group and how each field reads as "equipment · point". */
const BEARING_FORMS: Record<string, { group: AssetGroup; equipment: string }> = {
  '20-inch-r-stand': { group: 'roughing', equipment: '20" R stand' },
  '16-inch-r-stand': { group: 'roughing', equipment: '16" R stand' },
  intermill: { group: 'route', equipment: 'Intermill' },
  'old-continuous-stand': { group: 'route', equipment: 'OC stand' },
  'new-continuous-stand': { group: 'route', equipment: 'NC stand' },
};
/** The parts a form reads a bearing of, by the field's stem. */
const PART: Record<string, string> = {
  flywheel: 'Flywheel', 'reduction-gear': 'Reduction gear', 'pinion-gear': 'Pinion gear', 'pinion-gear-set-2': 'Pinion gear set 2',
};

/**
 * One bearing field → { equipment, point }: "old-c-stand-3-pinion-gear-d-side-c" → OC stand 3 · Pinion gear D side.
 * Since 25 Nov 2026 (the plant's Bearing_Temperature_ Forms sheet) a gearbox has several bearings — the field's
 * "-b2" … "-b5" is the bearing number, and the intermill has a second pinion gear set:
 * "reduction-gear-b4-nd-side-c" → Reduction gear B4 ND side; "pinion-gear-set-2-b2-d-side-c" → Pinion gear set 2 B2
 * D side. Bearing 1 keeps the name it always had (no "B1"), so its alerts and history carry on.
 */
export function bearingOf(form: string, field: string): { equipment: string; point: string } | null {
  const def = BEARING_FORMS[form];
  if (!def) return null;
  const m = /^(?:(?:old|new)-c-stand-(\d+)-)?(flywheel|reduction-gear|pinion-gear-set-2|pinion-gear)(?:-b(\d+))?-(d|nd)-side-c$/.exec(field);
  if (!m) return null;
  const bearing = m[3] && m[3] !== '1' ? ` B${m[3]}` : '';
  return { equipment: m[1] ? `${def.equipment} ${m[1]}` : def.equipment, point: `${PART[m[2]]}${bearing} ${m[4].toUpperCase()} side` };
}

/**
 * The entry's rolling size and how many of its line's stands ran at it; null where the form has no size
 * table, or the size is blank or not in the table (then every stand counts, as before).
 */
export function standsRun(form: string, res: Record<string, unknown>): { sizeMm: number; running: number; stands: number } | null {
  const t = RMD_STANDS_BY_SIZE.find((x) => x.form === form);
  if (!t) return null;
  const m = /(\d+(?:\.\d+)?)/.exec(String(res[t.sizeField] ?? ''));
  const sizeMm = m ? Number(m[1]) : NaN;
  const running = t.runningBySizeMm[sizeMm];
  return running ? { sizeMm, running, stands: t.stands } : null;
}

/** A bearing field of a stand not running at the entry's size: "old-c-stand-5-…" at 10 mm (OC 1–4 run). */
export function notRunningField(form: string, field: string, res: Record<string, unknown>): boolean {
  const run = standsRun(form, res);
  const m = /^(?:old|new)-c-stand-(\d+)-/.exec(field);
  return !!run && !!m && Number(m[1]) > run.running;
}

/** Oil tanks → group and label, by the field stem (level: "20-r-stand", temperature: "20-r-stand-c") — config/equipment.ts. */
const TANKS: [string, AssetGroup, string][] = RMD_OIL_TANK_DEFAULTS.map((t) => [t.tank, t.group, t.label]);

/** The default inside sizes (config/equipment.ts); the sizes in use come from the Equipment settings store. */
export const DEFAULT_TANK_SIZES = new Map<string, TankSize>(RMD_OIL_TANK_DEFAULTS.map((t) => [t.tank, { lengthM: t.lengthM, widthM: t.widthM, depthM: t.depthM }]));
const INCH_M = 0.0254;

/**
 * A level reading (inches) in litres, with the tank's capacity. The tanks are boxes with a flat bottom and
 * the level is the oil depth from the bottom: oil = level × length × width; capacity = length × width × depth.
 */
export function tankLitres(stem: string, inches: number, sizes: Map<string, TankSize> = DEFAULT_TANK_SIZES): { litres: number; capacityL: number } {
  const s = sizes.get(stem) ?? DEFAULT_TANK_SIZES.get(stem)!;
  return { litres: Math.round(inches * INCH_M * s.lengthM * s.widthM * 1000), capacityL: capacityL(s) };
}

/** A limit as a reading is judged by it. */
type Band = Pick<LimitSetting, 'min' | 'max' | 'critical'>;
/** The RMD limits these forms are judged by (plant settings ids). */
export interface RmdLimits { bearing: Band | null; flywheel: Band | null; oilTemp: Band | null; oilLevelPct: Band | null }
const rmdLimitsOf = (byId: Map<string, LimitSetting>): RmdLimits => ({
  bearing: byId.get('bearing-temp') ?? null, flywheel: byId.get('flywheel-temp') ?? null,
  oilTemp: byId.get('oil-tank-temp') ?? null, oilLevelPct: byId.get('oil-tank-level') ?? null,
});
/** The shipped defaults (config/limits.ts), for a caller without the settings store. */
export const DEFAULT_LIMITS: RmdLimits = rmdLimitsOf(new Map(limitsOf({ version: 1, updatedAt: null, updatedBy: null, limits: {} }, 'rmd').map((l) => [l.id, l])));

/** A reading with its limits and where it falls; `judged` is the figure the limit is for (oil level: % of capacity). */
export function withLimits(r: Omit<RmdReading, 'min' | 'max' | 'status' | 'severity'>, limit: Band | null, judged = r.value): RmdReading {
  const j = judge(judged, limit);
  if (!limit || !j) return { ...r, min: null, max: null, status: null, severity: null };
  return { ...r, min: limit.min, max: limit.max, status: j.status, severity: j.severity };
}
const bearingLimits = (point: string, limits: RmdLimits) => (point.startsWith('Flywheel') ? limits.flywheel : limits.bearing);

interface Entry { form: string; date: string; time: string | null; createdMs: number; res: Record<string, unknown> }

/** Every mechanical form this screen reads, by its logbook tag. */
const TAGS = [...Object.keys(BEARING_FORMS), 'oil-tank-level', 'oil-tank-temperature'].map((f) => PREFIX + f);

function toEntry(r: InsightEntry): Entry | null {
  const tag = String((r.tags ?? [])[0] ?? r.resultName ?? '');
  if (!tag.startsWith(PREFIX)) return null;
  const res = r.result ?? {};
  if (/\btest\b/i.test(String(res['remarks'] ?? ''))) return null;   // a test entry is not a reading
  const createdMs = Date.parse(r.createdAt ?? r.invocationTime ?? '');
  return {
    form: tag.slice(PREFIX.length), date: String(res['date'] ?? '').slice(0, 10),
    time: res['time'] ? String(res['time']) : null, createdMs: Number.isFinite(createdMs) ? createdMs : 0, res,
  };
}

/** Later entry first by its Date (the day the readings are for), then by when it was filled. */
const later = (a: Entry, b: Entry) =>
  a.date !== b.date ? a.date > b.date : (a.time ?? '') !== (b.time ?? '') ? (a.time ?? '') > (b.time ?? '') : a.createdMs > b.createdMs;
const order = (a: Entry, b: Entry) => (later(a, b) ? 1 : later(b, a) ? -1 : 0);

export function bearingGroup(entries: Entry[], group: AssetGroup, limits: RmdLimits = DEFAULT_LIMITS): Omit<RmdBearingGroup, 'lastDate'> {
  const mine = entries.filter((e) => BEARING_FORMS[e.form]?.group === group);
  // Per form, the latest entry; the group's latest reading is all of those together.
  const latestByForm = new Map<string, Entry>();
  for (const e of mine) {
    const cur = latestByForm.get(e.form);
    if (!cur || later(e, cur)) latestByForm.set(e.form, e);
  }
  const readingsOf = (e: Entry): RmdReading[] => Object.entries(e.res).flatMap(([field, v]) => {
    if (notRunningField(e.form, field, e.res)) return [];   // a stand not running at the entry's size
    const b = bearingOf(e.form, field);
    const c = num(v);
    return b && c !== null ? [withLimits({ ...b, value: c, at: e.date }, bearingLimits(b.point, limits))] : [];
  });
  const latest = [...latestByForm.values()].flatMap(readingsOf)
    .sort((a, b) => a.equipment.localeCompare(b.equipment, undefined, { numeric: true }) || a.point.localeCompare(b.point));
  const max = latest.reduce<RmdReading | null>((m, r) => (m === null || r.value > m.value ? r : m), null);
  // Trend: the hottest bearing of each entry, oldest first.
  const trend = [...mine].sort(order).map((e) => {
    const rs = readingsOf(e);
    return rs.length ? { at: e.date, equipment: BEARING_FORMS[e.form].equipment, maxC: Math.max(...rs.map((r) => r.value)) } : null;
  }).filter((x): x is NonNullable<typeof x> => x !== null);
  // History: every bearing of each entry, oldest first.
  const history = [...mine].sort(order).flatMap((e) => readingsOf(e).map((r) => ({ at: e.date, time: e.time, equipment: r.equipment, point: r.point, value: r.value })));
  // The stands not running at each form's latest entry: NA, with the size.
  const notRunning = [...latestByForm.values()].flatMap((e) => {
    const run = standsRun(e.form, e.res);
    if (!run) return [];
    const name = BEARING_FORMS[e.form].equipment;
    return Array.from({ length: run.stands - run.running }, (_, i) => ({ equipment: `${name} ${run.running + i + 1}`, sizeMm: run.sizeMm, at: e.date }));
  });
  return { latest, max, trend, history, notRunning, entries: mine.length };
}

export function oilGroup(entries: Entry[], group: AssetGroup, sizes: Map<string, TankSize> = DEFAULT_TANK_SIZES, limits: RmdLimits = DEFAULT_LIMITS): Omit<RmdOilGroup, 'levelLastDate' | 'temperatureLastDate'> {
  const tanks = TANKS.filter(([, g]) => g === group);
  const latest = (form: string) => entries.filter((e) => e.form === form)
    .reduce<Entry | null>((m, e) => (m === null || later(e, m) ? e : m), null);
  const lv = latest('oil-tank-level');
  const tp = latest('oil-tank-temperature');
  const level = lv ? tanks.flatMap(([stem, , label]) => {
    const v = num(lv.res[stem]);
    if (v === null) return [];
    const l = tankLitres(stem, v, sizes);
    // The level's limit is a share of the tank's capacity.
    return [{ ...withLimits({ equipment: label, point: 'Level', value: v, at: lv.date }, limits.oilLevelPct, (l.litres / l.capacityL) * 100), ...l }];
  }) : [];
  const temperature = tp ? tanks.flatMap(([stem, , label]) => {
    const v = num(tp.res[`${stem}-c`]);
    return v === null ? [] : [withLimits({ equipment: label, point: 'Temperature', value: v, at: tp.date }, limits.oilTemp)];
  }) : [];
  // Tanks differ in size: the lowest is the one with the least oil against its capacity.
  const fill = (r: RmdReading) => r.litres! / r.capacityL!;
  const min = level.reduce<RmdReading | null>((m, r) => (m === null || fill(r) < fill(m) ? r : m), null);
  return { level, temperature, minLevel: min };
}

/** What a card of a group reads: its bearings, its tanks' level, its tanks' temperature. */
type Kind = 'bearing' | 'level' | 'temperature';
export type RmdLastDates = Record<AssetGroup, Record<Kind, string | null>>;

/** Whether an entry has a reading of that kind for the group: a bearing of its stands, or one of its tanks. */
function carries(e: Entry, group: AssetGroup, kind: Kind): boolean {
  if (kind === 'bearing') {
    return BEARING_FORMS[e.form]?.group === group && Object.entries(e.res).some(([f, v]) => bearingOf(e.form, f) !== null && !notRunningField(e.form, f, e.res) && num(v) !== null);
  }
  const [form, suffix] = kind === 'level' ? ['oil-tank-level', ''] : ['oil-tank-temperature', '-c'];
  return e.form === form && TANKS.some(([stem, g]) => g === group && num(e.res[stem + suffix]) !== null);
}

/** Per group and kind, the latest Date up to `to` with a reading; null with none. */
export function lastDates(entries: Entry[], to: string): RmdLastDates {
  const last = (group: AssetGroup, kind: Kind) => entries.filter((e) => e.date && e.date <= to && carries(e, group, kind))
    .reduce<string | null>((a, e) => (a === null || e.date > a ? e.date : a), null);
  const of = (g: AssetGroup) => ({ bearing: last(g, 'bearing'), level: last(g, 'level'), temperature: last(g, 'temperature') });
  return { roughing: of('roughing'), route: of('route') };
}

export async function rmdAssetForms(env: Env, from: string, to: string): Promise<RmdAssetForms> {
  const startMs = Date.parse(`${from}T00:00:00+05:30`);
  const [read, sizes, limits] = await Promise.all([
    fetchFormsEntries(TAGS, startMs - LOOK_BACK_MS, env),
    // The tank sizes and limits in use: the defaults with any edit made on the dashboard.
    rmdTankSizes(env).catch(() => DEFAULT_TANK_SIZES),
    limitsInUse(env, 'rmd').then(rmdLimitsOf).catch(() => DEFAULT_LIMITS),
  ]);
  const rows = read.ok ? read.rows.map(toEntry).filter((e): e is Entry => e !== null) : [];
  const inPeriod = rows.filter((e) => e.date >= from && e.date <= to);
  /*
   * Each card's last day with a reading, up to the period end — from what was read, else (when any
   * card has none) once more further back; that read holds everything the first one did.
   */
  let last = lastDates(rows, to);
  const missing = Object.values(last).some((k) => Object.values(k).some((d) => d === null));
  if (missing && read.ok) {
    const older = await fetchFormsEntries(TAGS, startMs - LAST_ENTRY_LOOK_BACK_MS, env).catch(() => null);
    if (older?.ok) last = lastDates(older.rows.map(toEntry).filter((e): e is Entry => e !== null), to);
  }
  const bearing = (g: AssetGroup): RmdBearingGroup => ({ ...bearingGroup(inPeriod, g, limits), lastDate: last[g].bearing });
  const oil = (g: AssetGroup): RmdOilGroup => ({ ...oilGroup(inPeriod, g, sizes, limits), levelLastDate: last[g].level, temperatureLastDate: last[g].temperature });
  return {
    from, to,
    logbook: { connection: read.ok ? 'up' : 'down', message: read.ok ? MSG.LOGBOOK_UP : read.message },
    bearing: { roughing: bearing('roughing'), route: bearing('route') },
    oil: { roughing: oil('roughing'), route: oil('route') },
  };
}

/** One reading for the alert checker: which limit judges it, the asset and point, and when. */
export interface RmdAlertReading { limitId: string; asset: string; point: string; value: number; day: string; at: string; source: 'bearings' | 'oil-temp' | 'oil-level' }

/**
 * Every reading of the period, as the alert checker reads them (modules/alerts): each bearing (flywheel
 * points by the flywheel limit, the rest by the bearing limit), each tank's temperature, and each tank's
 * level as % of its capacity — the figures Asset Health judges. With each form's last Date up to `to`.
 */
export async function rmdAlertReadings(env: Env, from: string, to: string) {
  const startMs = Date.parse(`${from}T00:00:00+05:30`);
  const [read, sizes] = await Promise.all([
    fetchFormsEntries(TAGS, startMs - LOOK_BACK_MS, env),
    rmdTankSizes(env).catch(() => DEFAULT_TANK_SIZES),
  ]);
  const rows = read.ok ? read.rows.map(toEntry).filter((e): e is Entry => e !== null) : [];
  const readings: RmdAlertReading[] = [];
  for (const e of [...rows].sort(order)) {
    if (e.date < from || e.date > to) continue;
    const at = `${e.date} ${e.time ?? ''}`.trim();
    if (BEARING_FORMS[e.form]) {
      for (const [field, v] of Object.entries(e.res)) {
        if (notRunningField(e.form, field, e.res)) continue;   // a stand not running at the entry's size
        const b = bearingOf(e.form, field); const c = num(v);
        if (b && c !== null) readings.push({ limitId: b.point.startsWith('Flywheel') ? 'flywheel-temp' : 'bearing-temp', asset: b.equipment, point: b.point, value: c, day: e.date, at, source: 'bearings' });
      }
    } else if (e.form === 'oil-tank-temperature') {
      for (const [stem, , label] of TANKS) {
        const c = num(e.res[`${stem}-c`]);
        if (c !== null) readings.push({ limitId: 'oil-tank-temp', asset: label, point: 'Temperature', value: c, day: e.date, at, source: 'oil-temp' });
      }
    } else if (e.form === 'oil-tank-level') {
      for (const [stem, , label] of TANKS) {
        const v = num(e.res[stem]);
        if (v === null) continue;
        const l = tankLitres(stem, v, sizes);
        readings.push({ limitId: 'oil-tank-level', asset: label, point: 'Level', value: Math.round((l.litres / l.capacityL) * 1000) / 10, day: e.date, at, source: 'oil-level' });
      }
    }
  }
  let last = lastDates(rows, to);
  if (read.ok && Object.values(last).some((k) => Object.values(k).some((d) => d === null))) {
    const older = await fetchFormsEntries(TAGS, startMs - LAST_ENTRY_LOOK_BACK_MS, env).catch(() => null);
    if (older?.ok) last = lastDates(older.rows.map(toEntry).filter((e): e is Entry => e !== null), to);
  }
  const newest = (kind: Kind) => [last.roughing[kind], last.route[kind]].reduce<string | null>((a, d) => (d !== null && (a === null || d > a) ? d : a), null);
  return {
    ok: read.ok, message: read.ok ? MSG.LOGBOOK_UP : read.message, readings,
    lastDate: { bearings: newest('bearing'), 'oil-temp': newest('temperature'), 'oil-level': newest('level') },
  };
}

export type { Entry as RmdFormEntry };
