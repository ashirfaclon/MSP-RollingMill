/**
 * HSM delay hours by department (the user, 9 Dec 2026): the daily checklist splits the ERP's one DELAY_HRS figure into
 * Electrical, Mechanical, Operation. Field names as in the form spec ("Electrical Delay (hrs)" …); a slugged name or a
 * unit written differently still reads. One day per date (the latest filed); test entries left out. Made-up hours.
 */
import { describe, expect, test } from 'vitest';
import { delayDays, toDelayDay } from '../../src/modules/hsm/delays.service';
import type { InsightEntry } from '../../src/integrations/logbook/client';

const entry = (date: string, hrs: [unknown, unknown, unknown, unknown?], over: Record<string, unknown> = {}, createdAt = `${date}T10:00:00Z`) => ({
  createdAt,
  result: { Date: date, 'Electrical Delay (hrs)': hrs[0], 'Mechanical Delay (hrs)': hrs[1], 'Operation Delay (hrs)': hrs[2], 'Other Delay (hrs)': hrs[3], Remarks: '', 'Filled By': 'A. Kumar', ...over },
}) as unknown as InsightEntry;

describe('one entry', () => {
  test('four departments in hours (Others added 9 Dec 2026), remarks and who filled it', () => {
    expect(toDelayDay(entry('2026-12-08', [0.5, 1.25, 0, 0.4], { Remarks: 'Roll change' }))).toEqual({
      date: '2026-12-08', electricalHrs: 0.5, mechanicalHrs: 1.25, operationHrs: 0, otherHrs: 0.4, remarks: 'Roll change', filledBy: 'A. Kumar',
    });
  });

  test('an entry filed without the Others box (as the form sent it on 9 Dec 2026): Others blank, never 0', () => {
    const e = toDelayDay({ result: { Date: '2026-12-08', 'Electrical Delay (hrs)': 0.9, 'Mechanical Delay (hrs)': 0, 'Operation Delay (hrs)': 0, Remarks: '', 'Filled By': '' } } as unknown as InsightEntry)!;
    expect(e).toMatchObject({ electricalHrs: 0.9, otherHrs: null });
  });

  test('a slugged field name or a different unit still reads; a blank stays blank, never 0', () => {
    const e = toDelayDay({ result: { date: '2026-12-08', 'electrical-delay-hours': '0.75', 'Mechanical Delay': '', 'operation-delay-hrs': 2 } } as unknown as InsightEntry)!;
    expect(e).toMatchObject({ electricalHrs: 0.75, mechanicalHrs: null, operationHrs: 2 });
  });

  test('a test entry, or one without a date, is left out', () => {
    expect(toDelayDay(entry('2026-12-08', [1, 1, 1], { Remarks: 'test' }))).toBeNull();
    expect(toDelayDay(entry('2026-12-08', [1, 1, 1], { 'Filled By': 'Test entry' }))).toBeNull();
    expect(toDelayDay(entry('', [1, 1, 1]))).toBeNull();
  });
});

describe('the days', () => {
  test('one per date — a correction filed later replaces the first; oldest date first', () => {
    const days = delayDays([
      entry('2026-12-08', [1, 0, 0], {}, '2026-12-08T10:00:00Z'),
      entry('2026-12-07', [0, 2, 0]),
      entry('2026-12-08', [0.5, 0, 0.5], {}, '2026-12-09T04:00:00Z'),
    ]);
    expect(days.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-08']);
    expect(days[1]).toMatchObject({ electricalHrs: 0.5, operationHrs: 0.5 });
  });
});
