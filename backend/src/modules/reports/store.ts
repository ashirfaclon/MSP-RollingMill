/**
 * Report templates and the generation log, on this server's disk — the way the MSP Pellet dashboard keeps them (the
 * user, 12 Dec 2026: "do it the same way as pellet"; ported from branch V3, 6270fe5, backend/src/reports/store.ts).
 *
 * <ERP_CACHE_DIR>/reports/<mill>/templates/<id>.json, one file per template (an imported template carries its
 * original workbook), and <mill>/runs.json. A save bumps the version; the previous version's header is kept in
 * `history`. The folder is outside git and must move with the app when it moves to MSP's own server (plan §7).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Env } from '../../config/env';
import type { ReportMill } from './mills';

export interface TemplateDoc {
  id: string;
  name: string;
  version: number;
  visibility?: 'private' | 'shared';
  owner?: string | null;
  updatedAt?: number;
  updatedBy?: string | null;
  history?: { version: number; at: number; by: string | null }[];
  [k: string]: unknown;
}

export interface RunRow { id: string; tplId: string; tpl: string; at: number; label: string; by: string | null; formats: string; status: string }

const RUNS_CAP = 200;
const HISTORY_CAP = 30;

const millDir = (env: Env, mill: ReportMill) => resolve(env.erpCacheDir, 'reports', mill);
const tplDir = (env: Env, mill: ReportMill) => resolve(millDir(env, mill), 'templates');
const runsFile = (env: Env, mill: ReportMill) => resolve(millDir(env, mill), 'runs.json');

export const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
const fileOf = (env: Env, mill: ReportMill, id: string) => resolve(tplDir(env, mill), `${id}.json`);

function writeJson(file: string, doc: unknown): void {
  mkdirSync(resolve(file, '..'), { recursive: true });
  // Write beside, then rename: a crash mid-write must not leave half a template.
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(doc));
  renameSync(tmp, file);
}

/**
 * Empty values typed over LINKED cells of an Excel-format template, removed (Pellet, 4 Dec 2026): Delete on a linked
 * cell stored an empty override, and an override wins over the data, so the cell printed empty every day.
 */
type Edit = { v?: unknown; f?: unknown };
type Block = { sheet?: number; lc?: number; dayLabels?: boolean; rows?: Array<{ r: number; kind?: string }>; cols?: Array<{ c: number }> };
export function dropBlankLinkedEdits<T extends Record<string, unknown>>(doc: T): number {
  const edits = doc.edits as Record<string, Edit> | undefined;
  if (doc.mode !== 'format' || !edits || typeof edits !== 'object') return 0;
  const linked = new Set<string>();
  for (const b of (doc.blocks as Block[] | undefined) ?? []) {
    const sheet = b.sheet ?? 0;
    for (const row of b.rows ?? []) {
      if (row.kind === 'skip') continue;
      for (const col of b.cols ?? []) linked.add(`${sheet}|${row.r},${col.c}`);
      if (b.dayLabels && b.lc !== undefined) linked.add(`${sheet}|${row.r},${b.lc}`);
    }
  }
  for (const k of Object.keys((doc.cellBinds as Record<string, unknown> | undefined) ?? {})) linked.add(k);
  for (const sp of (doc.specials as Array<{ s: number; r: number; c: number }> | undefined) ?? []) linked.add(`${sp.s}|${sp.r},${sp.c}`);
  let n = 0;
  for (const [k, e] of Object.entries(edits)) {
    if (e && (e.f === undefined || e.f === null) && (e.v === '' || e.v === undefined || e.v === null) && linked.has(k)) { delete edits[k]; n += 1; }
  }
  return n;
}

export function getTemplate(env: Env, mill: ReportMill, id: string): TemplateDoc | null {
  if (!validId(id) || !existsSync(fileOf(env, mill, id))) return null;
  try {
    const t = JSON.parse(readFileSync(fileOf(env, mill, id), 'utf8')) as TemplateDoc;
    dropBlankLinkedEdits(t);
    return t;
  } catch { return null; }
}

/** A private template is its owner's alone; one saved before anyone was signed in is everyone's. */
export const canSee = (t: TemplateDoc, user: string | null) => t.visibility !== 'private' || !t.owner || t.owner === user;

export function listTemplates(env: Env, mill: ReportMill, user: string | null): TemplateDoc[] {
  const dir = tplDir(env, mill);
  if (!existsSync(dir)) return [];
  const out: TemplateDoc[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const t = getTemplate(env, mill, f.slice(0, -5));
    if (t && canSee(t, user)) out.push(t);
  }
  return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export type SaveResult = { ok: true; template: TemplateDoc } | { ok: false; status: number; error: string };

export function saveTemplate(env: Env, mill: ReportMill, id: string, body: Record<string, unknown>, user: string | null, now = Date.now()): SaveResult {
  if (!validId(id)) return { ok: false, status: 400, error: 'Template id must be letters, digits, _ or -.' };
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 200) : '';
  if (!name) return { ok: false, status: 400, error: 'A template needs a name.' };
  if (body.mode !== undefined && body.mode !== 'format' && body.mode !== 'table') return { ok: false, status: 400, error: 'Unknown template mode.' };
  const prev = getTemplate(env, mill, id);
  if (prev && !canSee(prev, user)) return { ok: false, status: 403, error: 'This template is private to someone else.' };
  const history = [...(prev?.history ?? [])];
  if (prev) history.push({ version: prev.version, at: prev.updatedAt ?? 0, by: prev.updatedBy ?? null });
  dropBlankLinkedEdits(body);
  const template: TemplateDoc = {
    ...body,
    id, name,
    // The server owns these: a stale browser tab cannot roll a version back or take a template over.
    version: (prev?.version ?? 0) + 1,
    owner: prev ? prev.owner ?? null : user,
    updatedAt: now,
    updatedBy: user,
    history: history.slice(-HISTORY_CAP),
  };
  writeJson(fileOf(env, mill, id), template);
  return { ok: true, template };
}

export function deleteTemplate(env: Env, mill: ReportMill, id: string, user: string | null): { ok: boolean; status: number; error?: string } {
  const t = getTemplate(env, mill, id);
  if (!t) return { ok: false, status: 404, error: 'No such template.' };
  if (!canSee(t, user)) return { ok: false, status: 403, error: 'This template is private to someone else.' };
  unlinkSync(fileOf(env, mill, id));
  return { ok: true, status: 200 };
}

export function listRuns(env: Env, mill: ReportMill): RunRow[] {
  try { return (JSON.parse(readFileSync(runsFile(env, mill), 'utf8')) as { runs: RunRow[] }).runs ?? []; } catch { return []; }
}

export function addRun(env: Env, mill: ReportMill, row: Omit<RunRow, 'id' | 'at' | 'by'>, user: string | null, now = Date.now()): RunRow {
  const run: RunRow = { ...row, id: `r_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now, by: user };
  writeJson(runsFile(env, mill), { runs: [run, ...listRuns(env, mill)].slice(0, RUNS_CAP) });
  return run;
}
