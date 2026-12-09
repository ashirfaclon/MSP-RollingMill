/**
 * RMD (TMT rolling mill) KPIs, mounted at /api/rmd. The ERP figures (production, running rate,
 * power, plan) take `mode` = all | online | offline.
 */
import type { FastifyInstance } from 'fastify';
import { loadEnv } from '../../config/env';
import { searchParams } from '../../shared/request';
import { parseGrain, parseRange, parseRmdMode } from '../hsm/params';
import { rmdPowerReport } from '../power/power.service';
import { rmdBillets } from './billets.service';
import { rmdCurrentTrend, rmdLive, rmdStationTrend } from './live.service';
import { rmdCondition } from './condition.service';
import { rmdMillSpeed } from './mill-speed.service';
import { rmdChemistry } from './chemistry.service';
import { rmdRunningRate } from './running-rate.service';
import { rmdProduction } from './production.service';
import { rmdCosting } from './costing.service';
import { rmdStock } from './stock.service';
import { rmdPlan } from './plan.service';
import { savedPlanDays, type SavedPlanDay } from '../forms-db/plan.store';
import { rmdAssetForms } from './asset.service';
import { isDate } from '../hsm/production.service';
import { HttpError } from '../../shared/http-error';
import { sharedFresh } from '../../shared/shared-fresh';
import { GROUP_MAX_MINUTES, MOTOR_MINUTES, rmdMotorTrend } from './motors.service';
import { RMD_STATIONS } from '../../integrations/historian/tags';

/** The historian writes about every 10 s; a 5 s share never hides a new reading for long. */
const LIVE_FRESH_MS = 5_000;
const ZONES = ['route', 'finishing'] as const;
const HOURS = [2, 6, 24, 72];

export async function rmdRoutes(app: FastifyInstance) {
  /** Billets in, per line (M1, M2): the Influx BILLET_COUNT counters, per plant day / week / month. */
  app.get('/billets', { config: { errorCode: 'rmd_billets_failed' } }, async (req) => {
    const q = searchParams(req);
    const { from, to } = parseRange(q);
    return rmdBillets(loadEnv(), from, to, parseGrain(q));
  });

  /** Power consumption: Σ actual kWh of the logbook forms Power Reading VCB 1 / 2 / 3, by the form's date. */
  app.get('/power', { config: { errorCode: 'rmd_power_failed' } }, async (req) => {
    const q = searchParams(req);
    const { from, to } = parseRange(q);
    return rmdPowerReport(loadEnv(), from, to, Date.now(), parseRmdMode(q));
  });

  /** The mill flow now: billets since 09:00 IST and every running-status point. */
  /** Live now — one historian read per 5 s however many screens poll it (sharedFresh). */
  app.get('/live', { config: { errorCode: 'rmd_live_failed' } }, async () => sharedFresh('rmd-live', LIVE_FRESH_MS, () => rmdLive(loadEnv())));

  /** One zone's points: running share per interval over the last 2 / 6 / 24 / 72 h. */
  app.get('/stations', { config: { errorCode: 'rmd_stations_failed' } }, async (req) => {
    const q = searchParams(req);
    const zone = q.get('zone') as (typeof ZONES)[number];
    if (!ZONES.includes(zone)) throw new HttpError(400, 'bad_zone', 'zone must be route or finishing');
    const hours = Number(q.get('hours') ?? 6);
    if (!HOURS.includes(hours)) throw new HttpError(400, 'bad_hours', `hours must be one of ${HOURS.join(', ')}`);
    return rmdStationTrend(loadEnv(), zone, hours);
  });

  /** One zone's drives: motor current (A) while running, per interval and over the period (RMD days). */
  app.get('/current', { config: { errorCode: 'rmd_current_failed' } }, async (req) => {
    const q = searchParams(req);
    const zone = q.get('zone') as (typeof ZONES)[number];
    if (!ZONES.includes(zone)) throw new HttpError(400, 'bad_zone', 'zone must be route or finishing');
    const { from, to } = parseRange(q);
    return rmdCurrentTrend(loadEnv(), zone, from, to);
  });

  /**
   * One zone's motor current or RPM, every stored reading (about every 10 s) over a rolling window (the plant, 9 Dec
   * 2026): 15 or 60 min for the group, 360 min for one drive. Shared for 5 s; read through the tail cache.
   */
  app.get('/motors', { config: { errorCode: 'rmd_motors_failed' } }, async (req) => {
    const q = searchParams(req);
    const zone = q.get('zone') as (typeof ZONES)[number];
    if (!ZONES.includes(zone)) throw new HttpError(400, 'bad_zone', 'zone must be route or finishing');
    const metric = q.get('metric') ?? 'current';
    if (metric !== 'current' && metric !== 'rpm') throw new HttpError(400, 'bad_metric', 'metric must be current or rpm');
    const minutes = Number(q.get('minutes') ?? 60);
    if (!(MOTOR_MINUTES as readonly number[]).includes(minutes)) throw new HttpError(400, 'bad_minutes', `minutes must be one of ${MOTOR_MINUTES.join(', ')}`);
    const drive = q.get('drive');
    if (drive && !RMD_STATIONS.some((s) => s.id === drive && s.zone === zone)) throw new HttpError(400, 'bad_drive', 'drive is not in that zone');
    if (minutes > GROUP_MAX_MINUTES && !drive) throw new HttpError(400, 'drive_needed', `over ${GROUP_MAX_MINUTES} min, one drive at a time`);
    return sharedFresh(`rmd-motors|${zone}|${metric}|${minutes}|${drive ?? ''}`, LIVE_FRESH_MS, () => rmdMotorTrend(loadEnv(), zone, metric, minutes, drive || null));
  });

  /** Condition Analytics mimic: each drive group's current and speed while running, over the period. */
  app.get('/condition', { config: { errorCode: 'rmd_condition_failed' } }, async (req) => {
    const { from, to } = parseRange(searchParams(req));
    return rmdCondition(loadEnv(), from, to);
  });

  /** Mill MPS: each mill's last speed reading of the period (m/s), and its trend. */
  app.get('/mill-speed', { config: { errorCode: 'rmd_mill_speed_failed' } }, async (req) => {
    const { from, to } = parseRange(searchParams(req));
    return rmdMillSpeed(loadEnv(), from, to);
  });

  /** Chemical composition: the SMS CCM lollipop samples for RMD in the period. */
  app.get('/chemistry', { config: { errorCode: 'rmd_chemistry_failed' } }, async (req) => {
    const { from, to } = parseRange(searchParams(req));
    return rmdChemistry(loadEnv(), from, to);
  });

  /** Running rate: ERP billet input ÷ adjusted running hours (single-stand time counts half). */
  app.get('/running-rate', { config: { errorCode: 'rmd_running_rate_failed' } }, async (req) => {
    const q = searchParams(req);
    const { from, to } = parseRange(q);
    return rmdRunningRate(loadEnv(), from, to, parseGrain(q), parseRmdMode(q));
  });

  /** Asset health: the logbook's Mill Bearing Temperature and Oil Tank forms, latest in the period. */
  app.get('/asset-forms', { config: { errorCode: 'rmd_asset_forms_failed' } }, async (req) => {
    const { from, to } = parseRange(searchParams(req));
    return rmdAssetForms(loadEnv(), from, to);
  });

  /** Production plan (month-wise FY plan spread to days and shifts) against ERP Prime + SL. */
  app.get('/plan', { config: { errorCode: 'rmd_plan_failed' } }, async (req) => {
    const q = searchParams(req);
    const { from, to } = parseRange(q);
    return rmdPlan(loadEnv(), from, to, parseRmdMode(q));
  });

  /** Finished stock by bar size in FGYRDP at the end of date `to` (ERP item ledger). */
  app.get('/stock', { config: { errorCode: 'rmd_stock_failed' } }, async (req) => {
    const to = searchParams(req).get('to') ?? '';
    if (!isDate(to)) throw new HttpError(400, 'bad_range', 'to must be a date (YYYY-MM-DD)');
    return rmdStock(loadEnv(), to);
  });

  /** Production and losses: the ERP Production Log Sheet (FA-SKJ), per date / week / month. */
  /** Costing: the plant's conversion cost sheet — Online, Offline and both columns, month by month (the user, 7 Dec 2026). */
  app.get('/costing', { config: { errorCode: 'rmd_costing_failed' } }, async (req) => {
    const { from, to } = parseRange(searchParams(req));
    return rmdCosting(loadEnv(), from, to);
  });

  app.get('/production', { config: { errorCode: 'rmd_production_failed' } }, async (req) => {
    const q = searchParams(req);
    const { from, to } = parseRange(q);
    const env = loadEnv();
    const mode = parseRmdMode(q);
    // The plan the plant efficiency is measured against (the user, 26 Nov 2026): the dashboard's Production Plan, per date.
    const saved = await savedPlanDays(env, 'rmd', from, to, mode).catch(() => new Map<string, SavedPlanDay>());
    const plan = new Map([...saved].map(([d, s]) => [d, s.dayMt + s.nightMt]));
    return rmdProduction(env, from, to, parseGrain(q), mode, plan);
  });
}
