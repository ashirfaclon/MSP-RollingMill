/**
 * HSM hydraulics (the user, 7 Dec 2026): the Media System daily checklist (six power packs: level %, oil °C, system
 * pressure bar) and the Pump House checklist (pumps 1, 2, 3, 8, 9, 10 summed; the cooling tower's recorded only).
 * Field names exactly as the forms' first entries sent them (7 Dec 2026: "Date", "Roughing HP Tank Oil Level (%)",
 * "Pump 1 Pressure (bar)" …); a slugged name or a unit written differently still reads. Test entries left out.
 */
import { describe, expect, test } from 'vitest';
import { latestPacks, PACKS, toMediaEntry, toPumpEntry } from '../../src/modules/hsm/hydraulics.service';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const asTyped = (s: string) => s;
const media = (date: string, over: Record<string, unknown> = {}, name = asTyped) => {
  const res: Record<string, unknown> = { [name('Date')]: date, [name('Checked By')]: 'R. Sahu' };
  PACKS.forEach((p, i) => {
    res[name(`${p.pack} Tank Oil Level (%)`)] = 80 - i;
    res[name(`${p.pack} Oil Temperature (°C)`)] = 40 + i;
    res[name(`${p.pack} System Pressure (bar)`)] = 100 + i * 10;
    res[name(`${p.pack} Remark`)] = '';
  });
  return { result: { ...res, ...over } };
};
const pumps = (date: string, over: Record<string, unknown> = {}) => {
  const res: Record<string, unknown> = { Date: date, Remarks: '', 'Checked By': 'R. Sahu', HOD: 'A. Rao' };
  for (let n = 1; n <= 12; n += 1) res[`Pump ${n} Pressure (bar)`] = n / 2;
  return { result: { ...res, ...over } };
};

describe('media system checklist', () => {
  test('six packs in the sheet\'s order, each with its three readings and group', () => {
    const e = toMediaEntry(media('2026-12-07'))!;
    expect(e.packs.map((p) => p.pack)).toEqual(['Roughing HP', 'Roughing LP', 'Vertical Edger', 'Finishing LP', 'Finishing HP 1', 'Finishing HP 2']);
    expect(e.packs[2]).toEqual({ pack: 'Vertical Edger', group: 'roughing', levelPct: 78, tempC: 42, pressureBar: 120, remark: null });
    expect(e.packs[5]).toMatchObject({ pack: 'Finishing HP 2', group: 'finishing', levelPct: 75, tempC: 45, pressureBar: 150 });
    expect(e.checkedBy).toBe('R. Sahu');
  });

  test('slugged names still read; a test entry is left out; blank stays blank', () => {
    const s = toMediaEntry(media('2026-12-07', {}, slug))!;
    expect(s.date).toBe('2026-12-07');
    expect(s.packs[2]).toMatchObject({ levelPct: 78, tempC: 42, pressureBar: 120 });
    const e = toMediaEntry(media('2026-12-07', { 'Finishing LP Oil Temperature (°C)': '' }))!;
    expect(e.packs[3]!.tempC).toBeNull();
    expect(toMediaEntry(media('2026-12-07', { 'Roughing LP Remark': 'test entry' }))).toBeNull();
    expect(toMediaEntry(media('2026-12-07', { 'Checked By': 'test' }))).toBeNull();
  });

  test('each pack\'s latest reading of the period', () => {
    const a = toMediaEntry(media('2026-12-05'))!;
    const b = toMediaEntry(media('2026-12-06', Object.fromEntries(['Tank Oil Level (%)', 'Oil Temperature (°C)', 'System Pressure (bar)']
      .map((f) => [`Roughing HP ${f}`, null]))))!;
    const latest = latestPacks([a, b]);
    expect(latest).toHaveLength(6);
    expect(latest[0]).toMatchObject({ pack: 'Roughing HP', date: '2026-12-05' });
    expect(latest[1]).toMatchObject({ pack: 'Roughing LP', date: '2026-12-06' });
  });
});

describe('pump house checklist', () => {
  test('mill pumps 1, 2, 3, 8, 9, 10 summed; cooling tower recorded only', () => {
    const e = toPumpEntry(pumps('2026-12-07'))!;
    expect(e.pumps.filter((p) => p.toMill).map((p) => p.pump)).toEqual([1, 2, 3, 8, 9, 10]);
    expect(e.pumps.filter((p) => !p.toMill).map((p) => p.pump)).toEqual([4, 5, 6, 7, 11, 12]);
    expect(e.millSumBar).toBe((1 + 2 + 3 + 8 + 9 + 10) / 2);
    expect(e.millFilled).toBe(6);
  });

  test('pump 1 is not pump 10 or 11; blanks are left out of the sum', () => {
    const e = toPumpEntry(pumps('2026-12-07', { 'Pump 1 Pressure (bar)': '', 'Pump 10 Pressure (bar)': 2 }))!;
    expect(e.pumps.find((p) => p.pump === 1)!.bar).toBeNull();
    expect(e.pumps.find((p) => p.pump === 10)!.bar).toBe(2);
    expect(e.millSumBar).toBe(1 + 1.5 + 4 + 4.5 + 2);
    expect(e.millFilled).toBe(5);
    expect(toPumpEntry(pumps('2026-12-07', { Remarks: 'TEST' }))).toBeNull();
    expect(toPumpEntry(pumps('2026-12-07', { 'Checked By': 'test' }))).toBeNull();
  });
});
