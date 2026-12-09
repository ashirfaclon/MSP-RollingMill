/**
 * RMD motor current and RPM, every reading as the historian stores it (the plant, 9 Dec 2026: "the data is minute-wise
 * — show it every second"). Influx keeps one reading about every 10 s for these tags (checked 9 Dec 2026: L1 S1
 * current and speed, 10–11 s apart), so every stored reading is the finest there is; nothing is averaged here.
 * Rolling windows only: the last 15 min or hour for a whole drive group, the last 6 h for one drive (about 2,160
 * readings) — longer periods stay on the per-minute view (rmdCurrentTrend). Read through the tail cache, so a window
 * polled every 10 s reads only its new readings from Influx, not the whole window again.
 */
import type { Env } from '../../config/env';
import type { RmdMotorMetric, RmdMotorTrend, RmdZoneId } from '../../contracts';
import { collect, esc, fluxTime, queryApi } from '../../integrations/influx';
import { historianConfigured } from '../../integrations/historian/client';
import { RMD_STATIONS, type RmdStationDef } from '../../integrations/historian/tags';
import { MSG } from '../../shared/messages';
import { tailRead, type TailPoint } from '../../shared/tail-cache';
import { round2 } from '../hsm/production.service';

/** Window lengths offered, minutes; the 6 h one is for one drive at a time. */
export const MOTOR_MINUTES = [15, 60, 360] as const;
export const GROUP_MAX_MINUTES = 60;
/** A gap longer than this between two readings is drawn as a gap, not a line across it. */
const GAP_MS = 60_000;

const fieldOf = (s: RmdStationDef, metric: RmdMotorMetric) => (metric === 'rpm' ? s.speedField : s.currentField);
const keyOf = (unit: string, group: string, field: string) => `${unit}|${group}|${field}`;

/** Readings with a gap marked by a null point, so the line breaks where the feed did. */
export function withGaps(points: [number, number][]): [number, number | null][] {
  const out: [number, number | null][] = [];
  for (let i = 0; i < points.length; i += 1) {
    if (i > 0 && points[i]![0] - points[i - 1]![0] > GAP_MS) out.push([points[i - 1]![0] + 1, null]);
    out.push(points[i]!);
  }
  return out;
}

/** The usual spacing of the readings, in seconds (the median gap); null with fewer than two. */
export function spacingSeconds(points: [number, number][]): number | null {
  const gaps = points.slice(1).map((p, i) => p[0] - points[i]![0]).filter((g) => g > 0 && g <= GAP_MS).sort((a, b) => a - b);
  return gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]! / 1000) : null;
}

export async function rmdMotorTrend(
  env: Env, zone: RmdZoneId, metric: RmdMotorMetric, minutes: number, drive: string | null, nowMs = Date.now(),
): Promise<RmdMotorTrend> {
  const defs = RMD_STATIONS.filter((s) => s.zone === zone && (!drive || s.id === drive));
  const base = {
    zone, metric, unit: metric === 'rpm' ? 'rpm' as const : 'A' as const, minutes, drive,
    from: new Date(nowMs - minutes * 60_000).toISOString(), to: new Date(nowMs).toISOString(),
  };
  const none = defs.map((s) => ({ id: s.id, line: s.line, label: s.label, points: [], latest: null, min: null, max: null }));
  if (!historianConfigured(env)) return { connection: 'down', message: MSG.HISTORIAN_NOT_CONFIGURED, ...base, everySeconds: null, series: none };

  const byKey = new Map(defs.map((s) => [keyOf(s.unitTag, s.group, fieldOf(s, metric)), s.id]));
  const filter = defs.map((s) => `(r.Unit == "${esc(s.unitTag)}" and r.Group == "${esc(s.group)}" and r._field == "${esc(fieldOf(s, metric))}")`).join(' or ');
  const read = async (fromMs: number, toMs: number): Promise<TailPoint[]> => {
    const rows = await collect<{ Unit: string; Group: string; _field: string; _time: string; _value: unknown }>(
      queryApi(env.influxUrl!, env.influxToken ?? `${env.influxUser}:${env.influxPassword ?? ''}`, env.influxOrg, 30_000), `
from(bucket: "${esc(env.influxBucket!)}")
  |> range(start: ${fluxTime(fromMs)}, stop: ${fluxTime(toMs)})
  |> filter(fn: (r) => r._measurement == "TMT-RMD")
  |> filter(fn: (r) => ${filter})
  |> keep(columns: ["Unit", "Group", "_field", "_time", "_value"])`);
    return rows.flatMap((r) => {
      const id = byKey.get(keyOf(r.Unit, r.Group, r._field));
      const v = Number(r._value);
      return id && Number.isFinite(v) ? [{ key: id, t: Date.parse(r._time), v }] : [];
    });
  };

  // The cache keeps the longest window this request can ask: an hour for a group, 6 h for one drive.
  const keepMinutes = drive ? Math.max(...MOTOR_MINUTES) : GROUP_MAX_MINUTES;
  try {
    const all = await tailRead(`rmd-motor|${zone}|${metric}|${drive ?? 'all'}`, keepMinutes * 60_000, nowMs, read);
    const fromMs = nowMs - minutes * 60_000;
    const series = defs.map((s) => {
      const pts = all.filter((p) => p.key === s.id && p.t >= fromMs).map((p): [number, number] => [p.t, round2(p.v)]);
      const vals = pts.map((p) => p[1]);
      return {
        id: s.id, line: s.line, label: s.label,
        points: withGaps(pts),
        latest: pts.length ? pts[pts.length - 1]! : null,
        min: vals.length ? Math.min(...vals) : null,
        max: vals.length ? Math.max(...vals) : null,
      };
    });
    const sample = series.find((s) => s.points.length > 2);
    return {
      connection: 'up', message: MSG.HISTORIAN_UP, ...base,
      everySeconds: sample ? spacingSeconds(sample.points.filter((p): p is [number, number] => p[1] !== null)) : null,
      series,
    };
  } catch {
    return { connection: 'down', message: MSG.HISTORIAN_UNREACHABLE, ...base, everySeconds: null, series: none };
  }
}
