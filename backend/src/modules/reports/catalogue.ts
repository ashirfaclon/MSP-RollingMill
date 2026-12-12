/**
 * Report Builder: everything a report cell of one mill can be linked to (plan §3). Ported from the MSP Pellet
 * dashboard's report builder (branch V3, 6270fe5, backend/src/reports/catalogue.ts) — same shape, so the builder
 * screen reads it unchanged — with this dashboard's sources:
 *
 *   influx   every Unit · Group · field the mill's measurement wrote in the last 7 days (one last() read, kept a day)
 *   logbook  every form of the mill (mills.ts prefixes) and every field it carries — numbers AND text (OK, GOOD,
 *            FE-550D, remarks; the RMD formats need them, plan §5). Forms are found by scanning the logbook in 3-day
 *            windows (one 30-day read stops at 10,000 entries and misses forms) and remembered on disk, so a form not
 *            filled for a while keeps its links
 *   erp      the ERP log sheet's fields, per rolling on HSM and RMD
 *   kpi      the dashboard's report totals (sources.ts)
 *
 * Ids are stable and HTML-safe: influx.<MILL>.<unit>.<group>.<field>, logbook.<formKey>.<field>,
 * erp.<MILL>.<rolling>.<FIELD>, kpi.<MILL>.<report>.<rolling>.<field>. A template stores ids only.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Env } from '../../config/env';
import { collect, esc, queryApi } from '../../integrations/influx';
import { historianConfigured } from '../../integrations/historian/client';
import { fetchFormEntries, fetchLogbookWindow, num } from '../../integrations/logbook/client';
import { DAY_MS, REPORT_MILLS, millOfForm, plantDateOf, addDays, type ReportMill } from './mills';
import { ERP_FIELDS, KPI_REPORTS, ROLLINGS, erpIsLevel, erpUnit, kpiFields, kpiLabel, kpiUnit, type Rolling } from './sources';

/** How a source aggregates by default in the builder (its DEF_AGG): a gauge averages, a flow adds up, text is the last. */
export type TagKind = 'gauge' | 'erpflow' | 'lab' | 'text';

export interface CatTag {
  id: string;
  name: string;
  src: 'influx' | 'logbook' | 'erp' | 'kpi';
  /** The mill's line (HSM, RMD …): the builder filters its source lists by it. */
  asset: string;
  /** The heading the leaf sits under: equipment, form, report. */
  grp: string;
  unit: string;
  kind: TagKind;
  dec: number;
  alias?: string;
}

export interface CatField { l: string; u: string; d: number; a: string; text?: boolean }
export interface CatForm { key: string; name: string; line: string; slug: string; groups: string[]; fields: Record<string, CatField> }

export interface Catalogue {
  lines: { id: string; label: string; division: string }[];
  tags: CatTag[];
  forms: Record<string, CatForm>;
  /** Per source: why it is missing or short. */
  errors: Record<string, string>;
  builtAt: number;
}

export type Resolved =
  | { src: 'influx'; measurement: string; unit: string; group: string | null; field: string }
  | { src: 'logbook'; tag: string; field: string }
  | { src: 'erp'; field: string; rolling: Rolling }
  | { src: 'kpi'; report: string; rolling: Rolling; field: string };

export const idSafe = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'x';
/** A logbook form's key in templates: its tag, made id-safe ("tmt-qc-lab/new-stand-side" → "tmt-qc-lab_new-stand-side"). */
export const formKeyOf = (tag: string) => idSafe(tag);

const reportsDir = (env: Env) => resolve(env.erpCacheDir, 'reports');
function readJson<T>(env: Env, name: string): T | null {
  try { return JSON.parse(readFileSync(resolve(reportsDir(env), name), 'utf8')) as T; } catch { return null; }
}
function writeJson(env: Env, name: string, doc: unknown): void {
  try { mkdirSync(reportsDir(env), { recursive: true }); writeFileSync(resolve(reportsDir(env), name), JSON.stringify(doc)); } catch { /* a convenience only */ }
}

/* ------------------------------------------------------------------ influx */

interface InfluxField { unit: string; group: string | null; field: string }

const ACR: Record<string, string> = { rpm: 'RPM', mps: 'MPS', fb: 'FB', rm: 'RM', fm: 'FM', pr: 'PR', cs: 'CS', fs: 'FS', tb: 'TB', vcb: 'VCB', dc: 'DC', ac: 'AC' };
/** "LOOPER_POSITION_FB1" → "Looper position FB1"; "Motor_Curren1" → "Motor curren1". */
export function fieldWords(field: string): string {
  return field.split(/[_\s]+/).filter(Boolean).map((w, i) => {
    const lw = w.toLowerCase(), m = /^([a-z]+)(\d+)$/.exec(lw);
    if (ACR[lw]) return ACR[lw];
    if (m && ACR[m[1]]) return ACR[m[1]] + m[2];
    return i === 0 ? lw.charAt(0).toUpperCase() + lw.slice(1) : lw;
  }).join(' ');
}
function influxUnit(field: string): string {
  if (/curr|amp/i.test(field)) return 'A';
  if (/rpm/i.test(field)) return 'RPM';
  if (/temp|pyro/i.test(field)) return '°C';
  if (/press/i.test(field)) return 'bar';
  if (/force/i.test(field)) return 't';
  return '';
}

const INFLUX_TTL_MS = DAY_MS;

async function influxFields(env: Env, mill: ReportMill, errors: Record<string, string>): Promise<InfluxField[]> {
  const measurement = REPORT_MILLS[mill].measurement;
  if (!measurement) return [];
  const file = `influx-fields-${mill}.json`;
  const saved = readJson<{ at: number; fields: InfluxField[] }>(env, file);
  if (saved && Date.now() - saved.at < INFLUX_TTL_MS && saved.fields.length) return saved.fields;
  try {
    if (!historianConfigured(env)) throw new Error('Plant historian connection not configured');
    const q = queryApi(env.influxUrl!, env.influxToken ?? `${env.influxUser}:${env.influxPassword ?? ''}`, env.influxOrg, 45_000);
    // last() per series is pushed down to storage: one cheap read lists every series written in the week.
    const rows = await collect<{ Unit?: string; Group?: string; _field: string }>(q, `
from(bucket: "${esc(env.influxBucket!)}")
  |> range(start: -7d)
  |> filter(fn: (r) => r._measurement == "${esc(measurement)}")
  |> last()
  |> keep(columns: ["Unit", "Group", "_field"])`);
    const fields = rows.map((r) => ({ unit: String(r.Unit ?? ''), group: r.Group ? String(r.Group) : null, field: String(r._field) }))
      .sort((a, b) => a.unit.localeCompare(b.unit) || (a.group ?? '').localeCompare(b.group ?? '') || a.field.localeCompare(b.field));
    if (!fields.length) throw new Error('no fields written in the last 7 days');
    writeJson(env, file, { at: Date.now(), fields });
    return fields;
  } catch (e) {
    errors.influx = `${(e as Error).message}${saved?.fields.length ? ' — showing the last known tag list' : ''}`;
    return saved?.fields ?? [];
  }
}

/* ------------------------------------------------------------------ logbook */

/**
 * Bookkeeping the logbook adds, never a form column. Date, time and shift are listed like any text field: a report shows
 * them (a sample's date of testing, the shift an inspection was done in); the engine also uses them to place an entry.
 */
const NOT_DATA = new Set(['browser-write-test', '__accessControl']);

export function formFieldLabel(key: string): string {
  return key.split('-').filter(Boolean).map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

/** The unit a form field's key ends in, as the plant's forms name them. */
export function formFieldUnit(key: string): string {
  const rules: [RegExp, string][] = [
    [/area-mm\d?$/, 'mm²'], [/-kg-cm\d?$/, 'kg/cm²'], [/-n-mm\d?$/, 'N/mm²'], [/-kg-m$/, 'kg/m'], [/-m-hr$/, 'm³/h'], [/-kwh(-|$)/, 'kWh'], [/-kvah(-|$)/, 'kVAh'],
    [/(^|-)c$/, '°C'], [/-mm\d?$/, 'mm'], [/-kn$/, 'kN'], [/-mt$/, 'MT'], [/-bar$/, 'bar'], [/-(hrs?|hours?)$/, 'h'], [/-g$/, 'g'],
    [/-pct$|percent/, '%'], [/-amp$|-current/, 'A'], [/-rpm$/, 'RPM'],
  ];
  for (const [re, u] of rules) if (re.test(key)) return u;
  return '';
}

/** "tmt-qc-lab/new-stand-side" → "Tmt qc lab · New stand side" unless the plant gave the form a title. */
function formTitle(resultName: string | undefined, tag: string): string {
  if (resultName && resultName !== tag && !resultName.includes('/')) return resultName.replace(/\s*Form$/i, '').trim();
  const [folder, name] = tag.includes('/') ? tag.split('/') : ['', tag];
  return [folder, name].filter(Boolean).map((p) => formFieldLabel(p)).join(' · ');
}

const SCAN_DAYS = 30;
const SCAN_STEP_DAYS = 3;
const SCAN_TTL_MS = 6 * 3_600_000;
let scanned: { at: number; p: Promise<string[]> } | null = null;

/**
 * Every form tag of any mill: filed in the last 30 days (3-day windows) or seen before (kept on disk), so a form the
 * plant fills rarely does not drop out of the lists between entries.
 */
async function knownFormTags(env: Env, errors: Record<string, string>): Promise<string[]> {
  if (scanned && Date.now() - scanned.at < SCAN_TTL_MS) return scanned.p;
  const p = (async () => {
    const saved = new Set(readJson<{ tags: string[] }>(env, 'form-tags.json')?.tags ?? []);
    const now = Date.now();
    let down: string | null = null;
    for (let i = 0; i < SCAN_DAYS / SCAN_STEP_DAYS; i++) {
      const w = await fetchLogbookWindow(now - (i + 1) * SCAN_STEP_DAYS * DAY_MS, now - i * SCAN_STEP_DAYS * DAY_MS, now, env);
      if (w.connection === 'down') { down = w.message; break; }
      for (const t of Object.keys(w.formCounts)) if (millOfForm(t)) saved.add(t);
    }
    if (down) errors.logbook = `${down}${saved.size ? ' — showing the last known form list' : ''}`;
    const tags = [...saved].sort();
    if (!down) writeJson(env, 'form-tags.json', { at: now, tags });
    return tags;
  })();
  scanned = { at: Date.now(), p };
  p.catch(() => { scanned = null; });
  return p;
}

/** A form's fields from its entries: a number nearly every time it is filled = numeric, otherwise text. */
export function fieldsFromEntries(results: Record<string, unknown>[]): Record<string, CatField> {
  const seen = new Map<string, number>(), numeric = new Map<string, number>();
  for (const res of results) {
    for (const [k, v] of Object.entries(res)) {
      if (NOT_DATA.has(k) || v === null || v === undefined || String(v).trim() === '') continue;
      seen.set(k, (seen.get(k) ?? 0) + 1);
      if (num(v) !== null) numeric.set(k, (numeric.get(k) ?? 0) + 1);
    }
  }
  const out: Record<string, CatField> = {};
  for (const [k, n] of seen) {
    const isNum = (numeric.get(k) ?? 0) / n >= 0.8;
    const u = isNum ? formFieldUnit(k) : '';
    out[k] = { l: formFieldLabel(k), u, d: isNum ? 2 : 0, a: k, ...(isNum ? {} : { text: true }) };
  }
  return out;
}

const FIELD_LOOKBACK_MS = 120 * DAY_MS;

async function millForms(env: Env, mill: ReportMill, tags: string[], errors: Record<string, string>): Promise<CatForm[]> {
  const mine = tags.filter((t) => millOfForm(t) === mill);
  const line = REPORT_MILLS[mill].line;
  const out: CatForm[] = [];
  const failed: string[] = [];
  // A few at a time: the logbook is shared with the rest of the dashboard.
  for (let i = 0; i < mine.length; i += 4) {
    await Promise.all(mine.slice(i, i + 4).map(async (tag) => {
      const r = await fetchFormEntries(tag, Date.now() - FIELD_LOOKBACK_MS, env);
      if (!r.ok) { failed.push(tag); return; }
      const fields = fieldsFromEntries(r.rows.map((x) => x.result ?? {}));
      if (!Object.keys(fields).length) return;
      out.push({ key: formKeyOf(tag), name: formTitle(r.rows[0]?.resultName, tag), line, slug: tag, groups: [], fields });
    }));
  }
  if (failed.length) errors.forms = `${failed.length} form${failed.length === 1 ? '' : 's'} could not be read: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ' …' : ''}`;
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ build */

interface Built { cat: Catalogue; index: Map<string, Resolved> }
const built = new Map<ReportMill, Built>();
const building = new Map<ReportMill, Promise<Built>>();
const TTL_MS = 10 * 60_000;

async function build(env: Env, mill: ReportMill): Promise<Built> {
  const M = REPORT_MILLS[mill];
  const errors: Record<string, string> = {};
  const tags: CatTag[] = [];
  const index = new Map<string, Resolved>();
  const add = (t: CatTag, r: Resolved) => { tags.push(t); index.set(t.id, r); };

  for (const f of await influxFields(env, mill, errors)) {
    const id = ['influx', M.line, f.unit, f.group ?? '-', f.field].map(idSafe).join('.');
    add({
      id, name: `${fieldWords(f.field)} (${f.field})`, src: 'influx', asset: M.line,
      grp: [f.unit, f.group].filter(Boolean).join(' · '), unit: influxUnit(f.field), kind: 'gauge', dec: 2, alias: f.field,
    }, { src: 'influx', measurement: M.measurement!, unit: f.unit, group: f.group, field: f.field });
  }

  const forms = await millForms(env, mill, await knownFormTags(env, errors), errors);
  for (const F of forms) {
    for (const [k, f] of Object.entries(F.fields)) {
      add({ id: `logbook.${F.key}.${k}`, name: `${F.name} · ${f.l}`, src: 'logbook', asset: M.line, grp: F.name, unit: f.u, kind: f.text ? 'text' : 'lab', dec: f.d, alias: k },
        { src: 'logbook', tag: F.slug, field: k });
    }
  }

  const rollings: Rolling[] = M.rolling ? ['all', 'online', 'offline'] : ['all'];
  for (const r of rollings) {
    for (const field of ERP_FIELDS[mill]) {
      add({
        id: `erp.${M.line}.${r}.${idSafe(field)}`, name: field, src: 'erp', asset: M.line,
        grp: `ERP log sheet${M.rolling ? ` · ${ROLLINGS[r]}` : ''}`, unit: erpUnit(field), kind: erpIsLevel(field) ? 'gauge' : 'erpflow', dec: 2, alias: field,
      }, { src: 'erp', field, rolling: r });
    }
  }

  // Each report's figures, from its totals over the last week (the fields do not depend on the period).
  const to = addDays(plantDateOf(mill, Date.now()), -1), from = addDays(to, -6);
  for (const rep of KPI_REPORTS[mill]) {
    let totals: Record<string, unknown> | null = null;
    try { totals = await rep.run(env, from, to, 'all'); } catch (e) { errors[`kpi.${rep.key}`] = String((e as Error).message ?? e).slice(0, 160); }
    if (!totals) continue;
    for (const r of rep.rollings) {
      for (const field of kpiFields(totals)) {
        add({
          id: `kpi.${M.line}.${rep.key}.${r}.${idSafe(field)}`, name: rep.fieldLabel?.(field) ?? kpiLabel(field), src: 'kpi', asset: M.line,
          grp: `Dashboard · ${rep.label}${rep.rollings.length > 1 ? ` · ${ROLLINGS[r]}` : ''}`, unit: rep.fieldUnit?.(field) ?? kpiUnit(field), kind: 'gauge', dec: 2, alias: field,
        }, { src: 'kpi', report: rep.key, rolling: r, field });
      }
    }
  }

  return {
    cat: {
      lines: [{ id: M.line, label: M.label, division: M.line }],
      tags, forms: Object.fromEntries(forms.map((f) => [f.key, f])), errors, builtAt: Date.now(),
    },
    index,
  };
}

async function ensure(env: Env, mill: ReportMill): Promise<Built> {
  const b = built.get(mill);
  if (b && Date.now() - b.cat.builtAt < TTL_MS) return b;
  let p = building.get(mill);
  if (!p) {
    p = build(env, mill).then((x) => { built.set(mill, x); return x; }).finally(() => building.delete(mill));
    building.set(mill, p);
  }
  // A stale list is served while the new one is built.
  return b ?? p;
}

export async function getCatalogue(env: Env, mill: ReportMill): Promise<Catalogue> {
  return (await ensure(env, mill)).cat;
}

/** What a template id points at; null for an id this mill's sources no longer carry. */
export async function resolveId(env: Env, mill: ReportMill, id: string): Promise<Resolved | null> {
  const hit = (await ensure(env, mill)).index.get(id);
  if (hit) return hit;
  return parseId(mill, id);
}

/**
 * An id read without the catalogue: logbook, ERP and KPI ids carry everything needed, so a link to a form not filled
 * lately, or a field the last week happened not to show, still reads its data.
 */
export function parseId(mill: ReportMill, id: string): Resolved | null {
  const M = REPORT_MILLS[mill];
  const parts = id.split('.');
  if (parts[0] === 'erp' && parts[1] === M.line && parts.length === 4 && (parts[2] in ROLLINGS)) {
    const field = ERP_FIELDS[mill].find((f) => idSafe(f) === parts[3]);
    return field ? { src: 'erp', field, rolling: parts[2] as Rolling } : null;
  }
  if (parts[0] === 'kpi' && parts[1] === M.line && parts.length === 5 && (parts[3] in ROLLINGS)) {
    const rep = KPI_REPORTS[mill].find((r) => r.key === parts[2]);
    return rep && rep.rollings.includes(parts[3] as Rolling) ? { src: 'kpi', report: rep.key, rolling: parts[3] as Rolling, field: parts[4] } : null;
  }
  return null;
}

/** Tests only. */
export function resetCatalogue() { built.clear(); building.clear(); scanned = null; }
