/** LSM sections rolled (the user, 14 Dec 2026): runs from the Production Sheet, named as Finished stock by size. Made-up entries. */
import { describe, expect, test } from 'vitest';
import type { InsightEntry } from '../../src/integrations/logbook/client';
import { billetName, sectionName, sectionRuns } from '../../src/modules/lsm/sections.service';

const e = (date: string, shift: string, section: string, start: string, billet = '110X110MM', remarks = ''): InsightEntry =>
  ({ result: { date: `${date}T00:00:00`, shift, section, 'billet-size': billet, 'start-time': `2026-12-20T${start}:00`, remarks } }) as unknown as InsightEntry;

describe('LSM sections rolled', () => {
  test('names as the plant\'s stock list does', () => {
    expect(sectionName('MC125X65')).toBe('MC 125×65');
    expect(sectionName('A65X65X6')).toBe('A 65×65×6');
    expect(sectionName(' mb100x50 ')).toBe('MB 100×50');
    expect(sectionName('Special')).toBe('Special');
    expect(billetName('110X110MM')).toBe('110×110 mm');
    expect(billetName('')).toBeNull();
  });

  test('a shift\'s entries back to back with one section are one run; a change is a new run; ordered on the 09:00 mill day', () => {
    const runs = sectionRuns([
      // Filed out of order; the night runs past midnight still come after the day's.
      e('2026-12-11', 'NIGHT', 'A65X65X5', '04:35'),
      e('2026-12-11', 'DAY', 'A65X65X8', '17:35'),
      e('2026-12-11', 'DAY', 'A65X65X6', '13:30'),
      e('2026-12-11', 'DAY', 'A65X65X6', '14:00'),
      e('2026-12-11', 'NIGHT', 'A65X65X6', '06:20'),
      e('2026-12-11', 'NIGHT', 'A65X65X5', '22:00'),
    ]);
    expect(runs).toEqual([
      { date: '2026-12-11', shift: 'Day', section: 'A 65×65×6', billet: '110×110 mm' },
      { date: '2026-12-11', shift: 'Day', section: 'A 65×65×8', billet: '110×110 mm' },
      { date: '2026-12-11', shift: 'Night', section: 'A 65×65×5', billet: '110×110 mm' },
      { date: '2026-12-11', shift: 'Night', section: 'A 65×65×6', billet: '110×110 mm' },
    ]);
  });

  test('no section, or a test entry: left out; no shift: kept as not given', () => {
    const runs = sectionRuns([
      e('2026-12-12', 'DAY', '', '10:00'),
      e('2026-12-12', 'DAY', 'MC75X40', '11:00', '125X125MM', 'test entry'),
      e('2026-12-12', '', 'MC75X40', '12:00', ''),
    ]);
    expect(runs).toEqual([{ date: '2026-12-12', shift: null, section: 'MC 75×40', billet: null }]);
  });
});
