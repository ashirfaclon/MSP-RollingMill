/**
 * Report Builder, mounted at /api/reports/<mill>/… — per-mill access is enforced by the auth hook (millOfPath): an HSM
 * user cannot read RMD's catalogue, values or templates. Ported from the MSP Pellet dashboard (branch V3, 6270fe5,
 * backend/src/reports/routes.ts) without its external report-server hook (plan §2). Scheduling is off (plan §9).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { loadEnv } from '../../config/env';
import { HttpError } from '../../shared/http-error';
import type { SessionClaims } from '../../plugins/auth';
import { getCatalogue } from './catalogue';
import { runRows, runValues, validRequest, validRows } from './engine';
import { REPORT_MILLS, hhmm, isReportMill, shiftsOf, type ReportMill } from './mills';
import { addRun, deleteTemplate, listRuns, listTemplates, saveTemplate } from './store';

/** Cells one request may ask for: a month of hourly rows on a wide sheet is ~15,000 (Pellet's cap). */
export const MAX_REQUESTS = 25_000;
/** A value request is ~150 bytes; an imported template carries its workbook (a few MB at most). */
const VALUES_BODY = 8 * 1024 * 1024;
const TEMPLATE_BODY = 20 * 1024 * 1024;

const millOf = (req: FastifyRequest<{ Params: { mill: string } }>): ReportMill => {
  const m = req.params.mill;
  if (!isReportMill(m)) throw new HttpError(400, 'bad_mill', 'mill must be hsm, rmd, lsm or rms');
  return m;
};
/** Who is saving, for ownership and the audit columns; null with sign-in switched off. */
const me = (req: FastifyRequest) => ((req as FastifyRequest & { user?: SessionClaims }).user?.email ?? null) || null;

export async function reportsRoutes(app: FastifyInstance) {
  app.get<{ Params: { mill: string } }>('/:mill/config', { config: { errorCode: 'reports_config_failed' } }, async (req) => {
    const mill = millOf(req);
    const M = REPORT_MILLS[mill];
    return {
      me: me(req),
      mill,
      lines: [{ id: M.line, label: M.label, division: M.line }],
      calendar: { dayStart: hhmm(M.dayStartHour), shifts: shiftsOf(mill) },
      rolling: M.rolling,
      features: { schedules: false, tableBuilder: true, designSheet: true, importExcel: true },
      limits: { requests: MAX_REQUESTS },
    };
  });

  app.get<{ Params: { mill: string } }>('/:mill/catalogue', { config: { errorCode: 'catalogue_failed' } }, async (req) => getCatalogue(loadEnv(), millOf(req)));

  app.post<{ Params: { mill: string }; Body: { requests?: unknown } }>('/:mill/values', { bodyLimit: VALUES_BODY, config: { errorCode: 'values_failed' } }, async (req) => {
    const mill = millOf(req);
    const list = req.body?.requests;
    if (!Array.isArray(list)) throw new HttpError(400, 'bad_requests', 'requests must be a list');
    if (list.length > MAX_REQUESTS) throw new HttpError(400, 'too_many', `At most ${MAX_REQUESTS} cells per request`);
    const bad = list.findIndex((r) => !validRequest(r));
    if (bad >= 0) throw new HttpError(400, 'bad_request', `Request ${bad} is not a valid value request`);
    return runValues(loadEnv(), mill, list);
  });

  /** Every entry of a form (or several) in a window, one row each: the "one row per sample" tables. */
  app.post<{ Params: { mill: string }; Body: unknown }>('/:mill/rows', { config: { errorCode: 'rows_failed' } }, async (req) => {
    const mill = millOf(req);
    if (!validRows(req.body)) throw new HttpError(400, 'bad_rows', 'forms, fields, from and to are required');
    return runRows(loadEnv(), mill, req.body);
  });

  app.get<{ Params: { mill: string } }>('/:mill/templates', { config: { errorCode: 'templates_failed' } }, async (req) => {
    const mill = millOf(req);
    const env = loadEnv();
    return { templates: listTemplates(env, mill, me(req)), runs: listRuns(env, mill).slice(0, 60) };
  });

  app.put<{ Params: { mill: string; id: string }; Body: Record<string, unknown> }>('/:mill/templates/:id', { bodyLimit: TEMPLATE_BODY, config: { errorCode: 'template_save_failed' } }, async (req) => {
    const mill = millOf(req);
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_template', 'A template document is required.');
    const r = saveTemplate(loadEnv(), mill, req.params.id, body, me(req));
    if (!r.ok) throw new HttpError(r.status, 'template_refused', r.error);
    return { template: r.template };
  });

  app.delete<{ Params: { mill: string; id: string } }>('/:mill/templates/:id', { config: { errorCode: 'template_delete_failed' } }, async (req) => {
    const mill = millOf(req);
    const r = deleteTemplate(loadEnv(), mill, req.params.id, me(req));
    if (!r.ok) throw new HttpError(r.status, 'template_refused', r.error ?? 'Not deleted.');
    return { ok: true };
  });

  app.post<{ Params: { mill: string }; Body: Record<string, unknown> }>('/:mill/runs', { config: { errorCode: 'run_log_failed' } }, async (req) => {
    const mill = millOf(req);
    const b = req.body ?? {};
    const s = (v: unknown, max: number) => String(v ?? '').slice(0, max);
    if (!b.tplId || !b.tpl) throw new HttpError(400, 'bad_run', 'tplId and tpl are required.');
    return { run: addRun(loadEnv(), mill, { tplId: s(b.tplId, 64), tpl: s(b.tpl, 200), label: s(b.label, 200), formats: s(b.formats, 40) || 'preview', status: s(b.status, 40) || 'Generated' }, me(req)) };
  });
}
