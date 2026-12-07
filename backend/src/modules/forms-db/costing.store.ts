/**
 * HSM costing in the logbook (the user, 7 Dec 2026): the month's typed figures of the plant's conversion cost sheet
 * ("2026 Costing - SEP26.xlsx" — "rate is self filled"), one entry per month under tag `ca-inputs/hsm-costing`,
 * written only by the dashboard; a month saved again is updated in place, its edits stamped in the entry.
 */
import type { Env } from '../../config/env';
import type { HsmCostingKey, HsmCostingSaveBody, SavedHsmCosting } from '../../contracts';
import { fetchFormEntries, num, saveFormEntries, type FormWrite } from '../../integrations/logbook/client';
import { HttpError } from '../../shared/http-error';
import { HSM_COSTING_FORM, tagOf } from './forms';

/** The popup's field → the entry's key. */
export const COSTING_KEYS: Record<HsmCostingKey, string> = {
  productionRate: 'production-rate-rs-mt',
  burningLossRate: 'burning-loss-rate-rs-mt',
  missRollRate: 'miss-roll-rate-rs-mt',
  sideTrimmingRate: 'side-trimming-rate-rs-mt',
  endCutRate: 'end-cut-rate-rs-mt',
  rejectRate: 'reject-rate-rs-mt',
  sideTrimmingMt: 'side-trimming-mt',
  powerRate: 'power-rate-rs-kwh',
  sparesRs: 'spares-and-stores-rs',
  rollRs: 'roll-rs',
  salaryRs: 'salary-to-employees-rs',
  contractRs: 'contract-worker-rs',
  recoilerMt: 'recoiler-mt',
  recoilerRate: 'recoiler-rate-rs-mt',
  capexRs: 'capex-recoiler-units-rs',
};
export const COSTING_FIELDS = Object.keys(COSTING_KEYS) as HsmCostingKey[];

const LOOK_BACK_MS = 400 * 86_400_000;
const mmYyyy = (month: string) => `${month.slice(5, 7)}-${month.slice(0, 4)}`;
const checkMonth = (m: unknown) => {
  if (!/^\d{4}-\d{2}$/.test(String(m))) throw new HttpError(400, 'bad_month', 'month must be YYYY-MM');
};

export function costingEntry(body: HsmCostingSaveBody): Record<string, unknown> {
  checkMonth(body?.month);
  const entry: Record<string, unknown> = { month: mmYyyy(body.month) };
  for (const k of COSTING_FIELDS) {
    const v = body.values?.[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new HttpError(400, 'bad_value', `${k} must be a number ≥ 0`);
    entry[COSTING_KEYS[k]] = v;
  }
  return entry;
}

export function saveHsmCosting(env: Env, body: HsmCostingSaveBody, filledBy: string): Promise<FormWrite> {
  return saveFormEntries(HSM_COSTING_FORM, [costingEntry(body)], (r) => String(r.month ?? ''), filledBy, env);
}

export async function savedHsmCosting(env: Env, month: string): Promise<SavedHsmCosting> {
  checkMonth(month);
  const empty: SavedHsmCosting = {
    month, saved: false, savedAt: null, savedBy: null,
    values: Object.fromEntries(COSTING_FIELDS.map((k) => [k, null])) as SavedHsmCosting['values'],
  };
  const read = await fetchFormEntries(tagOf(HSM_COSTING_FORM), Date.parse(`${month}-01T00:00:00+05:30`) - LOOK_BACK_MS, env);
  if (!read.ok) throw new HttpError(502, 'logbook_unreachable', read.message);
  const last = read.rows
    .filter((r) => String(r.result?.month ?? '') === mmYyyy(month))
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0];
  if (!last) return empty;
  const meta = last.metadata ?? {};
  return {
    month, saved: true,
    values: Object.fromEntries(COSTING_FIELDS.map((k) => [k, num(last.result?.[COSTING_KEYS[k]])])) as SavedHsmCosting['values'],
    savedAt: String(meta['editedAt'] ?? last.createdAt ?? '') || null,
    savedBy: String(meta['editedBy'] ?? meta['filledBy'] ?? '') || null,
  };
}
