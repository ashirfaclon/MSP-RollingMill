/**
 * Read only what is new — for raw historian windows that roll forward every few seconds (the user, 9 Dec 2026, after
 * the Pellet dashboard's segment cache: its historian sat at 95 % CPU on 28 Nov 2026 from whole windows re-read every
 * minute). A window "the last hour" polled every 10 s would ask Influx for the whole hour each time to add 10 s; here
 * the readings already held are kept and only the recent tail is read.
 *
 * Identical to a full read because raw readings are not aggregated: a reading's value depends on nothing else, so the
 * kept readings plus a fresh read of the tail are the whole window. What can differ, and how it is handled:
 *   - readings written LATE (the historian can run minutes behind): the last LATE_MS is always re-read, never kept;
 *   - later still: the whole window is re-read every FULL_REFRESH_MS;
 *   - a different window, series or field: a different key — a full read.
 */
export interface TailPoint { key: string; t: number; v: number }

/** The last this-long of a window is always re-read: the historian can write late. */
export const LATE_MS = 10 * 60_000;
/** The whole window is re-read this often, whatever is held. */
export const FULL_REFRESH_MS = 30 * 60_000;
const IDLE_MS = 30 * 60_000;
const MAX_ENTRIES = 64;

interface Entry { points: TailPoint[]; from: number; readTo: number; fullAt: number; usedAt: number }
const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<TailPoint[]>>();
const stats = { full: 0, tail: 0 };

/**
 * The readings of the last `keepMs` up to `nowMs` for `key`. `read(from, to)` asks the historian for [from, to).
 * Callers asking the same key at once share one read.
 */
export function tailRead(key: string, keepMs: number, nowMs: number, read: (fromMs: number, toMs: number) => Promise<TailPoint[]>): Promise<TailPoint[]> {
  const running = inflight.get(key);
  if (running) return running;
  const p = (async () => {
    const start = nowMs - keepMs;
    const e = entries.get(key);
    const full = !e || nowMs - e.fullAt >= FULL_REFRESH_MS || e.from > start + LATE_MS || e.readTo < start;
    if (full) {
      const points = (await read(start, nowMs)).sort((a, b) => a.t - b.t);
      stats.full += 1;
      entries.set(key, { points, from: start, readTo: nowMs, fullAt: nowMs, usedAt: nowMs });
      prune(nowMs);
      return points;
    }
    const tailFrom = Math.max(start, e.readTo - LATE_MS);
    const fresh = (await read(tailFrom, nowMs)).sort((a, b) => a.t - b.t);
    stats.tail += 1;
    const points = [...e.points.filter((p) => p.t >= start && p.t < tailFrom), ...fresh];
    entries.set(key, { points, from: start, readTo: nowMs, fullAt: e.fullAt, usedAt: nowMs });
    return points;
  })();
  inflight.set(key, p);
  return p.finally(() => inflight.delete(key));
}

function prune(nowMs: number) {
  for (const [k, e] of entries) if (nowMs - e.usedAt > IDLE_MS) entries.delete(k);
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
}

export const tailStats = () => ({ ...stats, entries: entries.size });
/** Tests only. */
export function clearTailCache() { entries.clear(); inflight.clear(); stats.full = 0; stats.tail = 0; }
