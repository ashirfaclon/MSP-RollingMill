/**
 * HSM and RMD costing in the logbook (the user, 7 Dec 2026): the month's typed figures of each mill's own conversion
 * cost sheet ("rate is self filled"), one entry per month under tag `ca-inputs/{hsm,rmd}-costing`, written only by the
 * dashboard; a month saved again is updated in place, its edits stamped in the entry.
 */
import type { Env } from '../../config/env';
import type { CostingSaveBody, HsmCostingKey, RmdCostingKey, SavedCosting } from '../../contracts';
import { fetchFormEntries, num, saveFormEntries, type FormWrite } from '../../integrations/logbook/client';
import { HttpError } from '../../shared/http-error';
import { HSM_COSTING_FORM, RMD_COSTING_FORM, tagOf } from './forms';

const LOOK_BACK_MS = 400 * 86_400_000;
const mmYyyy = (month: string) => `${month.slice(5, 7)}-${month.slice(0, 4)}`;
const checkMonth = (m: unknown) => {
  if (!/^\d{4}-\d{2}$/.test(String(m))) throw new HttpError(400, 'bad_month', 'month must be YYYY-MM');
};

/** One mill's costing entries: the popup's field → the entry's key. */
function costingStore<K extends string>(formId: string, keys: Record<K, string>) {
  const fields = Object.keys(keys) as K[];
  const entry = (body: CostingSaveBody<K>): Record<string, unknown> => {
    checkMonth(body?.month);
    const e: Record<string, unknown> = { month: mmYyyy(body.month) };
    for (const k of fields) {
      const v = body.values?.[k];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new HttpError(400, 'bad_value', `${k} must be a number ≥ 0`);
      e[keys[k]] = v;
    }
    return e;
  };
  const save = (env: Env, body: CostingSaveBody<K>, filledBy: string): Promise<FormWrite> =>
    saveFormEntries(formId, [entry(body)], (r) => String(r.month ?? ''), filledBy, env);
  const saved = async (env: Env, month: string): Promise<SavedCosting<K>> => {
    checkMonth(month);
    const empty: SavedCosting<K> = { month, saved: false, savedAt: null, savedBy: null, values: Object.fromEntries(fields.map((k) => [k, null])) as Record<K, null> };
    const read = await fetchFormEntries(tagOf(formId), Date.parse(`${month}-01T00:00:00+05:30`) - LOOK_BACK_MS, env);
    if (!read.ok) throw new HttpError(502, 'logbook_unreachable', read.message);
    const last = read.rows
      .filter((r) => String(r.result?.month ?? '') === mmYyyy(month))
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0];
    if (!last) return empty;
    const meta = last.metadata ?? {};
    return {
      month, saved: true,
      values: Object.fromEntries(fields.map((k) => [k, num(last.result?.[keys[k]])])) as Record<K, number | null>,
      savedAt: String(meta['editedAt'] ?? last.createdAt ?? '') || null,
      savedBy: String(meta['editedBy'] ?? meta['filledBy'] ?? '') || null,
    };
  };
  return { fields, entry, save, saved };
}

/** HSM — "2026 Costing - SEP26.xlsx". */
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
const hsm = costingStore(HSM_COSTING_FORM, COSTING_KEYS);
export const COSTING_FIELDS = hsm.fields;
export const costingEntry = hsm.entry;
export const saveHsmCosting = hsm.save;
export const savedHsmCosting = hsm.saved;

/** RMD — "Conversion_Cost_July26.xlsx". */
export const RMD_COSTING_KEYS: Record<RmdCostingKey, string> = {
  scrapRateOnline: 'online-scrap-rate-rs-mt',
  burningLossRateOnline: 'online-burning-loss-rate-rs-mt',
  shortLengthRateOnline: 'online-short-length-rate-rs-mt',
  scrapRateOffline: 'offline-scrap-rate-rs-mt',
  burningLossRateOffline: 'offline-burning-loss-rate-rs-mt',
  shortLengthRateOffline: 'offline-short-length-rate-rs-mt',
  powerRate: 'power-rate-rs-kwh',
  kwhPerMtOnline: 'online-power-kwh-mt',
  kwhPerMtOffline: 'offline-power-kwh-mt',
  rollRs: 'roll-consumption-rs',
  storeRs: 'store-consumption-rs',
  brandingRs: 'branding-rs',
  contractorRs: 'contractor-cost-rs',
  loadingContractorRs: 'loading-contractor-cost-rs',
  salaryRs: 'salary-rs',
  coalRs: 'coal-consumption-rs',
  pciRs: 'pci-cost-rs',
  reheatingRs: 're-heating-furnace-rs',
  salesCommissionPerMt: 'sales-commission-bandhan-rs-mt',
};
const rmd = costingStore(RMD_COSTING_FORM, RMD_COSTING_KEYS);
export const RMD_COSTING_FIELDS = rmd.fields;
export const rmdCostingEntry = rmd.entry;
export const saveRmdCosting = rmd.save;
export const savedRmdCosting = rmd.saved;
