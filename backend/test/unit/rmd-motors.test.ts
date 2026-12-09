/**
 * RMD motor current / RPM every stored reading (the plant, 9 Dec 2026), and the tail cache that keeps a rolling raw
 * window cheap on Influx: the first call reads the window, the next ones only the last LATE_MS — same readings as a
 * full read; a feed gap is drawn as a gap; the usual spacing (about 10 s) is reported.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { clearTailCache, LATE_MS, FULL_REFRESH_MS, tailRead, tailStats, type TailPoint } from '../../src/shared/tail-cache';
import { spacingSeconds, withGaps } from '../../src/modules/rmd/motors.service';

const T0 = Date.parse('2026-12-09T08:00:00Z');
/** A fake historian: one reading every 10 s for drive "A", value = seconds since T0; logs every read range. */
function historian() {
  const reads: [number, number][] = [];
  const read = async (from: number, to: number): Promise<TailPoint[]> => {
    reads.push([from, to]);
    const out: TailPoint[] = [];
    for (let t = Math.ceil((from - T0) / 10_000) * 10_000 + T0; t < to; t += 10_000) out.push({ key: 'A', t, v: (t - T0) / 1000 });
    return out;
  };
  return { reads, read };
}

describe('tail cache', () => {
  beforeEach(() => clearTailCache());
  const HOUR = 3_600_000;

  test('first call reads the whole window; the next only the recent tail — the same readings as a full read', async () => {
    const h = historian();
    const now1 = T0 + 2 * HOUR;
    const a = await tailRead('k', HOUR, now1, h.read);
    expect(h.reads).toEqual([[now1 - HOUR, now1]]);
    expect(a).toHaveLength(360);
    const now2 = now1 + 10_000;
    const b = await tailRead('k', HOUR, now2, h.read);
    expect(h.reads[1]).toEqual([now1 - LATE_MS, now2]);   // the last 10 min re-read, not the hour
    const full = await historian().read(now2 - HOUR, now2);
    expect(b.map((p) => p.t)).toEqual(full.map((p) => p.t));
    expect(tailStats()).toMatchObject({ full: 1, tail: 1 });
  });

  test('a reading written late inside the re-read tail is picked up', async () => {
    let late = false;
    const read = async (from: number, to: number) => {
      const out = await historian().read(from, to);
      return late ? out : out.filter((p) => p.t !== T0 + 2 * HOUR - 60_000);   // one reading missing at first
    };
    const now1 = T0 + 2 * HOUR;
    expect((await tailRead('k', HOUR, now1, read)).some((p) => p.t === now1 - 60_000)).toBe(false);
    late = true;
    expect((await tailRead('k', HOUR, now1 + 10_000, read)).some((p) => p.t === now1 - 60_000)).toBe(true);
  });

  test('the whole window is read again after FULL_REFRESH_MS, and callers at once share one read', async () => {
    const h = historian();
    await tailRead('k', HOUR, T0 + 2 * HOUR, h.read);
    await tailRead('k', HOUR, T0 + 2 * HOUR + FULL_REFRESH_MS, h.read);
    expect(h.reads[1]![1] - h.reads[1]![0]).toBe(HOUR);
    const now = T0 + 5 * HOUR;
    await Promise.all([tailRead('j', HOUR, now, h.read), tailRead('j', HOUR, now, h.read)]);
    expect(h.reads).toHaveLength(3);
  });
});

describe('readings as stored', () => {
  test('a gap over a minute breaks the line; the usual spacing is the median gap', () => {
    const pts: [number, number][] = [[0, 1], [10_000, 2], [20_000, 3], [200_000, 4], [210_000, 5]];
    expect(withGaps(pts)).toEqual([[0, 1], [10_000, 2], [20_000, 3], [20_001, null], [200_000, 4], [210_000, 5]]);
    expect(spacingSeconds(pts)).toBe(10);
    expect(spacingSeconds([[0, 1]])).toBeNull();
  });
});
