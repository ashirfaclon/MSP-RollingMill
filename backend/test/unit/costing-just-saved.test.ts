/**
 * Costing read back right after a save (the plant, 16 Dec 2026: a rate saved again "still shows the previous value"):
 * while the logbook still returns the entry as it was, the figures as saved; once it has caught up, the logbook's.
 * Made-up figures; the logbook is stubbed.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

const logbook = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('../../src/integrations/logbook/client', async (orig) => ({
  ...(await orig<typeof import('../../src/integrations/logbook/client')>()),
  fetchFormEntries: vi.fn(async () => ({ ok: true, rows: logbook.rows })),
  saveFormEntries: vi.fn(async () => ({ ok: true, saved: 1, added: 0, updated: 1, removed: 0 })),
}));

import type { Env } from '../../src/config/env';
import { RMD_COSTING_FIELDS, RMD_COSTING_KEYS, saveRmdCosting, savedRmdCosting } from '../../src/modules/forms-db/costing.store';

const env = {} as Env;
const values = (burning: number) => Object.fromEntries(RMD_COSTING_FIELDS.map((k) => [k, k === 'burningLossRate' ? burning : 100]));
const entry = (burning: number, editedAt: string) => ({
  createdAt: '2026-12-15T08:00:00.000Z',
  metadata: { editedAt, editedBy: 'someone' },
  result: { month: '12-2026', ...Object.fromEntries(RMD_COSTING_FIELDS.map((k) => [RMD_COSTING_KEYS[k], k === 'burningLossRate' ? burning : 100])) },
});

describe('costing read back after a save', () => {
  beforeEach(() => { logbook.rows = [entry(1000, '2026-12-16T08:00:00.000Z')]; });

  test('the logbook still has the old entry: the figures as saved', async () => {
    expect((await savedRmdCosting(env, '2026-12')).values.burningLossRate).toBe(1000);
    await saveRmdCosting(env, { month: '2026-12', values: values(1600) } as never, 'tester');
    const r = await savedRmdCosting(env, '2026-12');
    expect(r.values.burningLossRate).toBe(1600);
    expect(r.savedBy).toBe('tester');
  });

  test('the logbook has caught up: its entry, and the remembered save is dropped', async () => {
    await saveRmdCosting(env, { month: '2026-12', values: values(1700) } as never, 'tester');
    logbook.rows = [entry(1700, new Date(Date.now() + 1000).toISOString())];
    expect((await savedRmdCosting(env, '2026-12')).values.burningLossRate).toBe(1700);
    // Edited again elsewhere later: the logbook's value, not the remembered one.
    logbook.rows = [entry(1800, new Date(Date.now() + 2000).toISOString())];
    expect((await savedRmdCosting(env, '2026-12')).values.burningLossRate).toBe(1800);
  });
});
