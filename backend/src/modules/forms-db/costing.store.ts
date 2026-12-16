/**
 * HSM, RMD, LSM and RMS costing in the logbook (the user, 7 / 12 Dec 2026): the month's typed figures of each mill's own conversion
 * cost sheet ("rate is self filled"), one entry per month under tag `ca-inputs/{hsm,rmd,lsm,rms}-costing`, written only by the
 * dashboard; a month saved again is updated in place, its edits stamped in the entry.
 */
import type { Env } from '../../config/env';
import type { CostingSaveBody, HsmCostingKey, LsmCostingKey, RmdCostingKey, RmsCostingKey, SavedCosting } from '../../contracts';
import { fetchFormEntries, num, saveFormEntries, type FormWrite } from '../../integrations/logbook/client';
import { HttpError } from '../../shared/http-error';
import { HSM_COSTING_FORM, LSM_COSTING_FORM, RMD_COSTING_FORM, RMS_COSTING_FORM, tagOf } from './forms';

const LOOK_BACK_MS = 400 * 86_400_000;
const mmYyyy = (month: string) => `${month.slice(5, 7)}-${month.slice(0, 4)}`;
const checkMonth = (m: unknown) => {
  if (!/^\d{4}-\d{2}$/.test(String(m))) throw new HttpError(400, 'bad_month', 'month must be YYYY-MM');
};

/**
 * One mill's costing entries: the popup's field → the entry's key. `legacy`: older keys a field is read from when its
 * own is not in a saved entry (a month saved before the fields changed keeps what still applies).
 */
function costingStore<K extends string>(formId: string, keys: Record<K, string>, legacy: Partial<Record<K, string[]>> = {}) {
  const fields = Object.keys(keys) as K[];
  /**
   * The figures this backend has just saved, per month (the plant, 16 Dec 2026: a rate saved again "still shows the
   * previous value"). Right after a save the logbook can still return the entry as it was, so the screens reloaded
   * with the old figures and the plant saved again over the new ones. Read back until the logbook's entry is at least
   * as new as the save; kept 10 minutes at most.
   */
  const justSaved = new Map<string, { at: number; savedAt: string; savedBy: string; values: Record<K, number> }>();
  const JUST_SAVED_MS = 10 * 60_000;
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
  const save = async (env: Env, body: CostingSaveBody<K>, filledBy: string): Promise<FormWrite> => {
    const e = entry(body);
    const savedAt = new Date().toISOString();
    const out = await saveFormEntries(formId, [e], (r) => String(r.month ?? ''), filledBy, env);
    if (out.ok) justSaved.set(body.month, { at: Date.now(), savedAt, savedBy: filledBy, values: Object.fromEntries(fields.map((k) => [k, body.values[k]])) as Record<K, number> });
    return out;
  };
  const saved = async (env: Env, month: string): Promise<SavedCosting<K>> => {
    checkMonth(month);
    const empty: SavedCosting<K> = { month, saved: false, savedAt: null, savedBy: null, values: Object.fromEntries(fields.map((k) => [k, null])) as Record<K, null> };
    const read = await fetchFormEntries(tagOf(formId), Date.parse(`${month}-01T00:00:00+05:30`) - LOOK_BACK_MS, env);
    if (!read.ok) throw new HttpError(502, 'logbook_unreachable', read.message);
    const last = read.rows
      .filter((r) => String(r.result?.month ?? '') === mmYyyy(month))
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0];
    const mine = justSaved.get(month);
    if (mine && Date.now() - mine.at > JUST_SAVED_MS) justSaved.delete(month);
    else if (mine) {
      const stamp = String(last?.metadata?.['editedAt'] ?? last?.createdAt ?? '');
      // The logbook has not caught up with the save yet: the figures as saved.
      if (!last || stamp < mine.savedAt) return { month, saved: true, values: mine.values, savedAt: mine.savedAt, savedBy: mine.savedBy || null };
      justSaved.delete(month);
    }
    if (!last) return empty;
    const meta = last.metadata ?? {};
    return {
      month, saved: true,
      values: Object.fromEntries(fields.map((k) => [k,
        num(last.result?.[keys[k]]) ?? (legacy[k] ?? []).map((o) => num(last.result?.[o])).find((v) => v !== null) ?? null])) as Record<K, number | null>,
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
};
const hsm = costingStore(HSM_COSTING_FORM, COSTING_KEYS);
export const COSTING_FIELDS = hsm.fields;
export const costingEntry = hsm.entry;
export const saveHsmCosting = hsm.save;
export const savedHsmCosting = hsm.saved;

/** RMD — "Conversion_Cost_July26.xlsx". */
export const RMD_COSTING_KEYS: Record<RmdCostingKey, string> = {
  missRollRate: 'miss-roll-rate-rs-mt',
  endCutRate: 'end-cut-rate-rs-mt',
  chipOffRate: 'chip-off-rate-rs-mt',
  burningLossRate: 'burning-loss-rate-rs-mt',
  shortLengthRate: 'short-length-rate-rs-mt',
  powerRate: 'power-rate-rs-kwh',
  coalRate: 'coal-rate-rs-mt',
  rollRs: 'roll-consumption-rs',
  storeRs: 'store-consumption-rs',
  brandingRs: 'branding-rs',
  contractorRs: 'contractor-cost-rs',
  loadingContractorRs: 'loading-contractor-cost-rs',
  salaryRs: 'salary-rs',
  pciRs: 'pci-cost-rs',
  reheatingRs: 're-heating-furnace-rs',
  salesCommissionOnlinePerMt: 'online-sales-commission-bandhan-rs-mt',
  salesCommissionOfflinePerMt: 'offline-sales-commission-bandhan-rs-mt',
};
/**
 * Months saved before the rates became one per row for both rollings (9 Dec 2026): the Online rate carries over (the
 * scrap rate to miss roll, end cut and chip off). Power kWh/MT now comes from the dashboard, and coal is a rate per MT
 * of coal — no old figure carries over to that.
 */
const RMD_LEGACY: Partial<Record<RmdCostingKey, string[]>> = {
  missRollRate: ['online-scrap-rate-rs-mt'],
  endCutRate: ['online-scrap-rate-rs-mt'],
  chipOffRate: ['online-scrap-rate-rs-mt'],
  burningLossRate: ['online-burning-loss-rate-rs-mt'],
  shortLengthRate: ['online-short-length-rate-rs-mt'],
  // One sales commission rate until 9 Dec 2026: it carries to both.
  salesCommissionOnlinePerMt: ['sales-commission-bandhan-rs-mt'],
  salesCommissionOfflinePerMt: ['sales-commission-bandhan-rs-mt'],
};
const rmd = costingStore(RMD_COSTING_FORM, RMD_COSTING_KEYS, RMD_LEGACY);
export const RMD_COSTING_FIELDS = rmd.fields;
export const rmdCostingEntry = rmd.entry;
export const saveRmdCosting = rmd.save;
export const savedRmdCosting = rmd.saved;

/** LSM — "EBIDITA & CONVERSION COST NOV LSM.xls" (12 Dec 2026). */
export const LSM_COSTING_KEYS: Record<LsmCostingKey, string> = {
  productionRate: 'billet-rate-rs-mt',
  burningLossRate: 'burning-loss-rate-rs-mt',
  shortLengthRate: 'short-length-rate-rs-mt',
  endCutRate: 'end-cut-rate-rs-mt',
  missRollRate: 'miss-roll-rate-rs-mt',
  frontEndCutRate: 'front-end-cut-rate-rs-mt',
  powerRate: 'power-rate-rs-kwh',
  sparesRs: 'spares-and-stores-rs',
  rollRs: 'roll-rs',
  salaryRs: 'salary-to-employees-rs',
  contractRs: 'contract-worker-rs',
  adminRs: 'admin-corporate-rs',
  headOfficeRs: 'head-office-rs',
  logisticsRs: 'logistic-and-freight-rs',
  auxPowerRs: 'aux-power-corp-rs',
  localAdminRs: 'local-admin-expense-rs',
  automobileRs: 'automobile-rs',
  salesCommissionPerMt: 'sales-commission-rs-mt',
};
const lsm = costingStore(LSM_COSTING_FORM, LSM_COSTING_KEYS);
export const LSM_COSTING_FIELDS = lsm.fields;
export const lsmCostingEntry = lsm.entry;
export const saveLsmCosting = lsm.save;
export const savedLsmCosting = lsm.saved;

/** RMS — "Cost Sheet RMS Main.xlsx" (12 Dec 2026). */
export const RMS_COSTING_KEYS: Record<RmsCostingKey, string> = {
  productionRate: 'billet-rate-rs-mt',
  burningLossRate: 'burning-loss-rate-rs-mt',
  endCutRate: 'end-cut-rate-rs-mt',
  frontEndCutRate: 'front-end-cut-rate-rs-mt',
  missRollRate: 'miss-roll-rate-rs-mt',
  powerRate: 'power-rate-rs-kwh',
  sparesPerMt: 'spares-and-stores-rs-mt',
  adminPerMt: 'admin-rs-mt',
  adminElectricalPerMt: 'admin-corporate-electrical-rs-mt',
  headOfficePerMt: 'head-office-rs-mt',
  logisticsPerMt: 'logistic-and-freight-rs-mt',
  automobilePerMt: 'automobile-rs-mt',
  salesCommissionPerMt: 'sales-commission-rs-mt',
  salaryRs: 'salary-to-employees-rs',
  contractRs: 'contract-worker-rs',
  rollRs: 'roll-rs',
};
const rms = costingStore(RMS_COSTING_FORM, RMS_COSTING_KEYS);
export const RMS_COSTING_FIELDS = rms.fields;
export const rmsCostingEntry = rms.entry;
export const saveRmsCosting = rms.save;
export const savedRmsCosting = rms.saved;
