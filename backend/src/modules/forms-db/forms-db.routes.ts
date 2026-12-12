/**
 * The dashboard's config forms, mounted at /api/forms — the popups save here and read back:
 *   POST /plan/:mill, GET /plan/:mill?month[&rolling]   production plan (one entry per date; RMD per date and rolling)
 *   POST /ca/:mill,   GET /ca/:mill?month     CA inputs (one entry per month)
 *   POST /hsm/variance, POST /hsm/setup       HSM checklists
 *   POST /{hsm,rmd,lsm,rms}/costing, GET /{hsm,rmd,lsm,rms}/costing?month   the mill's conversion cost sheet (one entry per month)
 *   GET/POST /equipment/hsm-motors            HSM stand motors' rated current (defaults + dashboard edits)
 *   GET/POST /equipment/rmd-tanks             RMD gearbox oil tanks' inside size (defaults + dashboard edits)
 * Writes need a signed-in user (the auth hook); the entry records who saved it.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { loadEnv } from '../../config/env';
import { searchParams } from '../../shared/request';
import { HttpError } from '../../shared/http-error';
import type { CaInputsBody, FormSaveResult, HsmCostingSaveBody, HsmMotorRatingsBody, LsmCostingSaveBody, PlanSaveBody, RmdCostingSaveBody, RmdOilTanksBody, RmsCostingSaveBody, SetupSaveBody, VarianceSaveBody } from '../../contracts';
import type { FormWrite } from '../../integrations/logbook/client';
import { CA_FORM, CONFIG_MILLS, HSM_COSTING_FORM, HSM_MOTOR_FORM, LSM_COSTING_FORM, RMD_COSTING_FORM, RMS_COSTING_FORM, PLAN_FORM, RMD_TANK_FORM, SETUP_FORM, VARIANCE_FORM, type ConfigMill } from './forms';
import { hsmMotorRatings, rmdOilTanks, saveHsmMotorRatings, saveRmdOilTanks } from './equipment.store';
import { rollingOf, savePlan, savedPlan } from './plan.store';
import { saveCaInputs, savedCaInputs } from './ca.store';
import { saveSetup, saveVariance } from './checklist.store';
import { saveHsmCosting, savedHsmCosting, saveLsmCosting, savedLsmCosting, saveRmdCosting, savedRmdCosting, saveRmsCosting, savedRmsCosting } from './costing.store';

const millOf = (m: string): ConfigMill => {
  if (!CONFIG_MILLS.includes(m as ConfigMill)) throw new HttpError(400, 'bad_mill', 'mill must be hsm, rmd, lsm or rms');
  return m as ConfigMill;
};
/** Who saved it: the signed-in IOsense user, else (sign-in off, e.g. local) the dashboard. */
const filledByOf = (req: FastifyRequest) => (req.user as { sub?: string; email?: string | null } | undefined)?.email || (req.user as { sub?: string } | undefined)?.sub || 'rolling-mill-dashboard';
const done = (form: string, w: FormWrite): FormSaveResult => {
  if (!w.ok) throw new HttpError(502, 'logbook_write_failed', `${w.message}${w.saved ? ` (${w.saved} saved before it stopped)` : ''}`);
  return { ok: true, form, entries: w.saved };
};

export async function formsDbRoutes(app: FastifyInstance) {
  app.post<{ Params: { mill: string }; Body: PlanSaveBody }>('/plan/:mill', { config: { errorCode: 'plan_save_failed' } }, async (req) => {
    const mill = millOf(req.params.mill);
    return done(PLAN_FORM[mill], await savePlan(loadEnv(), mill, req.body, filledByOf(req)));
  });
  app.get<{ Params: { mill: string } }>('/plan/:mill', { config: { errorCode: 'plan_read_failed' } }, async (req) => {
    const q = searchParams(req);
    return savedPlan(loadEnv(), millOf(req.params.mill), q.get('month') ?? '', rollingOf(q.get('rolling')));
  });

  app.post<{ Params: { mill: string }; Body: CaInputsBody }>('/ca/:mill', { config: { errorCode: 'ca_save_failed' } }, async (req) => {
    const mill = millOf(req.params.mill);
    return done(CA_FORM[mill], await saveCaInputs(loadEnv(), mill, req.body, filledByOf(req)));
  });
  app.get<{ Params: { mill: string } }>('/ca/:mill', { config: { errorCode: 'ca_read_failed' } }, async (req) =>
    savedCaInputs(loadEnv(), millOf(req.params.mill), searchParams(req).get('month') ?? ''));

  // HSM costing: the plant's conversion cost sheet, one entry a month (the user, 7 Dec 2026).
  app.post<{ Body: HsmCostingSaveBody }>('/hsm/costing', { config: { errorCode: 'costing_save_failed' } }, async (req) =>
    done(HSM_COSTING_FORM, await saveHsmCosting(loadEnv(), req.body, filledByOf(req))));
  app.get('/hsm/costing', { config: { errorCode: 'costing_read_failed' } }, async (req) =>
    savedHsmCosting(loadEnv(), searchParams(req).get('month') ?? ''));
  app.post<{ Body: RmdCostingSaveBody }>('/rmd/costing', { config: { errorCode: 'costing_save_failed' } }, async (req) =>
    done(RMD_COSTING_FORM, await saveRmdCosting(loadEnv(), req.body, filledByOf(req))));
  app.get('/rmd/costing', { config: { errorCode: 'costing_read_failed' } }, async (req) =>
    savedRmdCosting(loadEnv(), searchParams(req).get('month') ?? ''));
  // LSM costing: the plant's conversion cost sheet, one entry a month (the user, 12 Dec 2026).
  app.post<{ Body: LsmCostingSaveBody }>('/lsm/costing', { config: { errorCode: 'costing_save_failed' } }, async (req) =>
    done(LSM_COSTING_FORM, await saveLsmCosting(loadEnv(), req.body, filledByOf(req))));
  app.get('/lsm/costing', { config: { errorCode: 'costing_read_failed' } }, async (req) =>
    savedLsmCosting(loadEnv(), searchParams(req).get('month') ?? ''));
  // RMS costing: the plant's operating profit sheet, one entry a month (the user, 12 Dec 2026).
  app.post<{ Body: RmsCostingSaveBody }>('/rms/costing', { config: { errorCode: 'costing_save_failed' } }, async (req) =>
    done(RMS_COSTING_FORM, await saveRmsCosting(loadEnv(), req.body, filledByOf(req))));
  app.get('/rms/costing', { config: { errorCode: 'costing_read_failed' } }, async (req) =>
    savedRmsCosting(loadEnv(), searchParams(req).get('month') ?? ''));

  app.post<{ Body: VarianceSaveBody }>('/hsm/variance', { config: { errorCode: 'variance_save_failed' } }, async (req) =>
    done(VARIANCE_FORM, await saveVariance(loadEnv(), req.body, filledByOf(req))));
  app.post<{ Body: SetupSaveBody }>('/hsm/setup', { config: { errorCode: 'setup_save_failed' } }, async (req) =>
    done(SETUP_FORM, await saveSetup(loadEnv(), req.body, filledByOf(req))));

  app.get('/equipment/hsm-motors', { config: { errorCode: 'motor_ratings_read_failed' } }, async () => hsmMotorRatings(loadEnv()));
  app.post<{ Body: HsmMotorRatingsBody }>('/equipment/hsm-motors', { config: { errorCode: 'motor_ratings_save_failed' } }, async (req) =>
    done(HSM_MOTOR_FORM, await saveHsmMotorRatings(loadEnv(), req.body, filledByOf(req))));
  app.get('/equipment/rmd-tanks', { config: { errorCode: 'oil_tanks_read_failed' } }, async () => rmdOilTanks(loadEnv()));
  app.post<{ Body: RmdOilTanksBody }>('/equipment/rmd-tanks', { config: { errorCode: 'oil_tanks_save_failed' } }, async (req) =>
    done(RMD_TANK_FORM, await saveRmdOilTanks(loadEnv(), req.body, filledByOf(req))));
}
