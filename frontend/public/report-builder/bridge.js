/* =====================================================================
   Report Builder bridge — swaps the screen's simulated data and browser storage for this
   dashboard's backend (backend/src/modules/reports, /api/reports/<mill>/…).

   Modelled on the MSP Pellet dashboard's bridge.js (branch V3, commit 6270fe5): the general
   parts are kept as Pellet wrote them (transport, value batching, the library on the server,
   Generate → Excel, the Excel-style cell editor, blank overrides, decimals); Pellet's
   hand-mapped plant formats (LAB FORMAT, log sheets, Beneficiation, PGP) are not here.
   Ours: one mill per page (the dashboard's mill), its day start and Day / Night shifts from
   the backend, ERP and dashboard-KPI sources in the list, and CSV cells made safe so Excel
   never runs a form remark as a formula.

   Loaded after the screen's own script, so the function declarations below replace the
   screen's simulated ones of the same name.
   ===================================================================== */

/* ---------- transport: the host page's fetch carries the dashboard session ---------- */
const BR = (() => { try { return (window.parent !== window && window.parent.__reportsBridge) || null } catch (e) { return null } })();
const BR_MILL = (BR && BR.mill && BR.mill()) || new URLSearchParams(location.search).get('mill') || 'rmd';
const brUrl = p => (BR ? BR.apiUrl(p) : p);
async function brApi(path, method, body) {
  const init = { method: method || 'GET' };
  if (body !== undefined) { init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(body) }
  const url = brUrl('/api/reports/' + BR_MILL + path);
  const r = await (BR ? BR.fetch(url, init) : fetch(url, init));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || (typeof j.error === 'string' ? j.error : '') || 'HTTP ' + r.status);
  return j;
}

let BR_ME = null, BR_LINES = [], BR_ERRORS = {};
/** The mill's line (HSM, RMD …): every source and report of this page belongs to it. */
function brLine() { return BR_LINES.length ? BR_LINES[0].id : String(BR_MILL).toUpperCase() }
const brIsLine = a => BR_LINES.some(l => l.id === a);

/* ---------- the mill's calendar: day start and the dashboard's two shifts ---------- */
function brApplyConfig(cfg) {
  BR_ME = cfg.me || null;
  if (cfg.calendar) {
    DEF_DAYSTART = cfg.calendar.dayStart;
    DEF_SHIFTS = cfg.calendar.shifts.map(s => ({ k: s.k, s: s.s, e: s.e }));
  }
}

/* ---------- catalogue ---------- */
function brApplyCatalogue(c) {
  BR_LINES = c.lines; BR_ERRORS = c.errors || {};
  for (const k of Object.keys(SCOPES)) delete SCOPES[k];
  for (const k of Object.keys(SCOPE_SHORT)) delete SCOPE_SHORT[k];
  for (const l of c.lines) { SCOPES[l.id] = l.label; SCOPE_SHORT[l.id] = l.id }
  ASSETS.length = 0; ASSETS.push('All', ...c.lines.map(l => l.id));
  for (const k of Object.keys(BUNDLES)) delete BUNDLES[k];

  CATL.length = 0; for (const k of Object.keys(CAT)) delete CAT[k];
  for (const t of c.tags) { const o = { base: 0, noise: 0, ...t }; o.agg = DEF_AGG[o.kind] || 'avg'; CATL.push(o); CAT[o.id] = o }

  for (const k of Object.keys(LABF)) delete LABF[k];
  for (const [fk, F] of Object.entries(c.forms)) {
    const o = { name: F.name, line: F.line, slug: F.slug, groups: F.groups || [], fields: {} };
    for (const [k, f] of Object.entries(F.fields)) o.fields[k] = { l: f.l, b: 0, n: 0, u: f.u, d: f.d, a: f.a, text: !!f.text };
    LABF[fk] = o;
  }
  // The screen's own index of every form: match keys for titles, headers and sample points (as Pellet).
  for (const [fk, F] of Object.entries(LABF)) {
    F.key = fk; F.tal = [...new Set([F.name, F.name.replace(/\b(report|form)\b/gi, ''), F.name.replace(/\(.*$/, ''), F.slug.split('/').pop()].map(x => nrm(x).replace(/-/g, '')))].filter(Boolean);
    F.gl = (F.groups || []).map(g => ({ key: slug(g), label: g, n: nrm(g) }));
    for (const [k, f] of Object.entries(F.fields)) { f.key = k; f.al = [...new Set([nrm(f.l), nrm(k)])].filter(Boolean) }
  }
}

/** A tag name typed in an imported sheet → the historian field that carries it (Pellet's matching, on this mill). */
function brRealTag(tpl, id) {
  const code = String(id).replace(/^influx\./, '').toUpperCase();
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const mine = CATL.filter(t => t.src === 'influx');
  const hit = mine.find(t => norm(t.alias) === code);
  if (hit) return hit.id;
  const words = code.split('_').filter(Boolean);
  if (words.length < 3) return null;
  const toksOf = t => new Set(norm(t.alias + ' ' + t.name).split('_').filter(Boolean));
  const cands = mine.map(t => ({ t, k: toksOf(t) })).filter(x => words.every(w => x.k.has(w))).sort((a, b) => a.k.size - b.k.size);
  return cands.length && (cands.length === 1 || cands[0].k.size < cands[1].k.size) ? cands[0].t.id : null;
}
/** Every source on this page is the mill's own. */
function brSameLine(tpl, id) { return !!CAT[id] }
/** Forms a table title names — only the most specific (as Pellet). */
function formsFromTitle(t) {
  const n = nrm(t).replace(/-/g, ''); if (!n) return [];
  const hits = Object.values(LABF).map(F => ({ F, len: Math.max(0, ...F.tal.filter(a => a.length >= 3 && n.includes(a)).map(a => a.length)) })).filter(x => x.len);
  const best = Math.max(0, ...hits.map(x => x.len));
  return hits.filter(x => x.len === best).map(x => x.F.key);
}

/* ---------- values: asked for in batches; a cell reads null until its batch lands ---------- */
const BR_VAL = new Map(), BR_PEND = new Map(), BR_WARN = new Set();
let brFlushT = null, brInflight = 0;
FCACHE.clear = () => { BR_VAL.clear(); BR_WARN.clear() };

function brNeed(key, req) {
  if (BR_VAL.has(key)) return BR_VAL.get(key);
  if (!BR_PEND.has(key)) { BR_PEND.set(key, { k: key, ...req }); clearTimeout(brFlushT); brFlushT = setTimeout(brFlush, 40); brBusy() }
  return null;
}
function brBusy() { const el = $('#brBusy'); if (el) el.classList.toggle('hidden', !(brInflight || BR_PEND.size)) }
async function brFlush() {
  const batch = [...BR_PEND.values()]; BR_PEND.clear(); if (!batch.length) return;
  brInflight++; brBusy();
  const fresh = [];
  try {
    for (let i = 0; i < batch.length; i += 5000) {
      const part = batch.slice(i, i + 5000);
      const j = await brApi('/values', 'POST', { requests: part });
      for (const r of part) BR_VAL.set(r.k, j.values[r.k] == null ? null : j.values[r.k]);
      for (const w of j.warnings || []) if (!BR_WARN.has(w)) { BR_WARN.add(w); fresh.push(w) }
    }
    brValueError(null);
  } catch (e) {
    // Leave the cells empty rather than retrying on every redraw; Refresh asks again.
    for (const r of batch) if (!BR_VAL.has(r.k)) BR_VAL.set(r.k, null);
    fresh.push('Values could not be read: ' + e.message);
    brValueError(e.message);
  }
  brInflight--; brBusy();
  fresh.slice(0, 3).forEach(w => toast('⚠ ' + w));
  brRerender();
}
/** A report whose values could not be read stays visibly marked: an empty sheet would read as "no data" (Pellet). */
function brValueError(msg) {
  let bar = document.getElementById('brValErr');
  if (!msg) { if (bar) bar.remove(); return }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'brValErr';
    bar.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:10000;max-width:760px;padding:10px 14px;border-radius:8px;background:#b42318;color:#fff;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35);display:flex;gap:12px;align-items:center';
    document.body.appendChild(bar);
  }
  bar.innerHTML = '<span><b>Report values could not be read</b> — the cells are empty because of this, not because no data was filed. ' + esc(msg) + '</span>'
    + '<button style="border:1px solid #fff;background:transparent;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer" onclick="BR_VAL.clear();brValueError(null);if(S.run)regenerate();else brRerender()">Retry</button>';
}
/** Draw whatever is on screen again, now that more values are in hand. */
function brRerender() {
  if (!S.tpl || S.view !== 'builder') return;
  const a = document.activeElement;
  // Never redraw under someone typing: the formula bar and Properties are rebuilt wholesale.
  if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.id !== 'fq' && a.id !== 'catQ' && !a.closest('#modal')) { setTimeout(brRerender, 600); return }
  if (S.run) {
    if (S.run.fmt) S.run.grid = fmtGrid(S.run.tpl, S.run.ctx);
    else { const keep = S.run, r = buildRun(keep.tpl, keep.ctx); r.matrix = buildMatrix(r); r.ms = keep.ms; r.at = keep.at; S.run = r }
  }
  if (S.tab === 'preview') renderPreview();
  else if (S.tab === 'design') { refreshSheet(); renderInspector() }
}

function fetchAgg(id, agg, from, to, sc) {
  const t = CAT[id]; if (!t) throw new Error('Unknown tag "' + id + '"');
  agg = agg || t.agg;
  if (t.kind === 'kpi' && t.f) return evalNode(parseF(t.f), { range: { from, to }, scope: sc });
  // A tag name found in an imported sheet that no historian field matches yet: nothing to read.
  if (!(to > from) || t.asset === 'Sheet tags') return null;
  return brNeed('t|' + id + '|' + agg + '|' + from + '|' + to, { kind: 'tag', id, agg, from, to });
}
function labAgg(fk, field, grp, from, to, agg) {
  if (!LABF[fk] || !(to > from)) return null;
  const f = LABF[fk].fields[field];
  // A text column (OK, GOOD, a grade) has no average: its last entry of the window.
  agg = agg || (f && f.text ? 'last' : 'avg');
  return brNeed('l|' + fk + '|' + field + '|' + (grp || '') + '|' + agg + '|' + from + '|' + to, { kind: 'lab', form: fk, field, group: grp || null, agg, from, to });
}
function srcValue(tpl, src, w, at) {
  if (src.type === 'tag') { const t = CAT[src.tag]; if (!t) return null; const r = fetchAgg(src.tag, src.agg || t.agg, w.from, w.to, tpl.scope); return isNum(r) ? Math.round(r * 10 ** t.dec) / 10 ** t.dec : r }
  const F = LABF[src.form], f = F && F.fields[src.field]; if (!f) return null;
  const g = src.group || null;
  const v = at != null
    ? (at <= NOW ? brNeed('a|' + src.form + '|' + src.field + '|' + (g || '') + '|' + at, { kind: 'labAt', form: src.form, field: src.field, group: g, at }) : null)
    : labAgg(src.form, src.field, g, w.from, w.to);
  return isNum(v) ? Math.round(v * 10 ** f.d) / 10 ** f.d : v;
}

/* A linked cell with a multiplier (cb.mul) is scaled after it is read (as Pellet). */
const brFmtCompute = fmtCompute;
fmtCompute = function (tpl, ctx) {
  const out = brFmtCompute(tpl, ctx);
  for (const [k, cb] of Object.entries(tpl.cellBinds || {})) {
    if (!cb.mul) continue;
    const [s0, rc] = k.split('|'), v = out[+s0] && out[+s0].get(rc);
    if (isNum(v)) out[+s0].set(rc, Math.round(v * cb.mul * 100) / 100);
  }
  return out;
};

/* ---------- source list (design sheet): this mill's Influx, forms, ERP and dashboard KPIs ---------- */
function fmtTreeData() {
  const q = S.fq.toLowerCase(), hit = (a, b) => !q || (a + ' ' + b).toLowerCase().includes(q);
  const sec = { influx: {}, logbook: {}, erp: {}, kpi: {} };
  for (const t of CATL) {
    if (t.src === 'logbook' || !sec[t.src] || !hit(t.name, t.id + ' ' + (t.alias || '') + ' ' + (t.grp || ''))) continue;
    const g = t.grp || 'Other';
    (sec[t.src][g] = sec[t.src][g] || []).push({ kind: 'tag', id: t.id, name: t.name, meta: t.unit || '' });
  }
  for (const F of Object.values(LABF)) {
    for (const f of Object.values(F.fields)) {
      if (!hit(f.l, F.name + ' ' + f.key)) continue;
      (sec.logbook[F.name] = sec.logbook[F.name] || []).push({ kind: 'lab', id: F.key + '.' + f.key, name: f.l, meta: f.text ? 'text' : f.u });
    }
  }
  return sec;
}
function fmtTreeRender() {
  const el = $('#flist'); if (!el) return;
  const sec = fmtTreeData(), q = !!S.fq; const hd = fmtHint(); $('#fhint').innerHTML = `<div class="hint ${hd.k}">${hd.t}</div>`;
  const names = { influx: 'Influx (plant historian)', logbook: 'Logbook (forms)', erp: 'ERP log sheet', kpi: 'Dashboard KPIs' };
  let h = '';
  for (const s of ['logbook', 'influx', 'erp', 'kpi']) {
    const groups = Object.entries(sec[s]), cnt = groups.reduce((a, [, v]) => a + v.length, 0); if (!cnt) continue;
    const so = q || S.fopen.has(s);
    h += `<div class="t1${so ? ' open' : ''}" onclick="fmtTog('${s}')"><span class="car">▸</span><span class="dot d-${s}"></span>${names[s]}<small>${cnt}</small></div>`; if (!so) continue;
    for (const [g, items] of groups) {
      const gk = s + '/' + g, go = q || S.fopen.has(gk) || groups.length === 1;
      h += `<div class="t2${go ? ' open' : ''}" data-tog="${esc(gk)}"><span class="car">▸</span>${esc(g)}<small>${items.length}</small></div>`; if (!go) continue;
      h += items.map(x => `<div class="tl" draggable="true" data-k="${x.kind}" data-id="${esc(x.id)}" title="Drag onto a cell – or click to link the selected cell"><span class="grip">⋮⋮</span><span class="tn">${esc(x.name)}</span><small>${esc(x.meta)}</small></div>`).join('');
    }
  }
  el.innerHTML = h || '<div class="hint">Nothing found.</div>';
}
function splitByScope() { toast('Every source here is this mill’s own.') }

/* ---------- CSV: a cell that starts like a formula is written as text ----------
   A form remark such as "=1+1" or "@cmd" would otherwise run when the file is opened in Excel
   (CSV formula injection). Numbers, negative ones included, are left as they are. */
function brCsvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d[\d,]*(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function exportCsv() {
  if (!S.run) return;
  const rows = matrixRows().map(r => r.map(c => brCsvCell(c.v)).join(','));
  download(slug(S.run.tpl.name) + '_' + S.run.ctx.date + '.csv', new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv' }));
}
function fmtExportCsv() {
  const rep = S.run, t = rep.tpl, si = rep.si || 0, sh = t.sheets[si];
  let maxR = sh.maxR, maxC = sh.maxC;
  for (const k of rep.grid.comp[si].keys()) { const [r, c] = k.split(',').map(Number); maxR = Math.max(maxR, r); maxC = Math.max(maxC, c) }
  const lines = [];
  for (let r = 0; r <= maxR; r++) {
    const row = [];
    for (let c = 0; c <= maxC; c++) row.push(brCsvCell(fmtFmtVal(rep.grid.val(si, r, c)).replace(/,(?=\d{2,3}(\D|$))/g, '')));
    lines.push(row.join(','));
  }
  download(slug(sh.name) + '_' + rep.ctx.date + '.csv', new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
}

/* ---------- library on the server ---------- */
let BR_DEFAULTS = [];
function persist() {
  // The screen logs a run by pushing onto S.runs and calling persist(): send that one row.
  const r = S.runs[0];
  if (r && !r._sent) {
    r._sent = 1; if (BR_ME) r.by = BR_ME;
    brApi('/runs', 'POST', { tplId: r.tplId, tpl: r.tpl, label: r.label, formats: r.formats, status: r.status }).catch(() => {});
  }
}
function brPut(doc) {
  const body = clone(doc); delete body.builtin;
  return brApi('/templates/' + encodeURIComponent(doc.id), 'PUT', body).then(j => {
    const s = j.template, i = S.lib.findIndex(x => x.id === s.id);
    if (i >= 0) S.lib[i] = s; else S.lib.unshift(s);
    return s;
  });
}
function saveTemplate(asNew) {
  const t = S.tpl;
  if (asNew) { t.id = uid('t'); t.version = 0; delete t.builtin; delete t.owner; delete t.history }
  const sent = clone(t);
  S.dirty = false; renderTop();
  brPut(sent).then(s => {
    if (S.tpl && S.tpl.id === s.id) { for (const k of ['version', 'updatedAt', 'updatedBy', 'owner', 'history']) S.tpl[k] = s[k]; delete S.tpl.builtin; renderTop() }
    if (S.view === 'library') renderLibrary();
    toast('Template saved · v' + s.version);
  }).catch(e => {
    if (S.tpl && S.tpl.id === sent.id) { S.dirty = true; renderTop() }
    toast('⚠ Not saved: ' + e.message);
  });
}
function dupLib(id) {
  const t = clone(S.lib.find(x => x.id === id)); t.id = uid('t'); t.name += ' (copy)'; t.version = 0;
  delete t.builtin; delete t.owner; delete t.history;
  brPut(t).then(() => { renderLibrary(); toast('Copied') }).catch(e => toast('⚠ Not copied: ' + e.message));
}
function delLib(id) {
  const t = S.lib.find(x => x.id === id);
  modal(`<div class="mh"><h3>Delete template?</h3></div><div class="mb">“${esc(t.name)}” will be removed for everyone who can see it.</div><div class="mft"><span class="sp"></span><button class="btn" onclick="closeModal()">Cancel</button><button class="btn danger" onclick="brDelete('${id}')">Delete</button></div>`);
}
function brDelete(id) {
  closeModal();
  brApi('/templates/' + encodeURIComponent(id), 'DELETE').then(() => {
    S.lib = S.lib.filter(x => x.id !== id);
    if (S.tpl && S.tpl.id === id) { S.tpl = null; S.dirty = false }
    renderLibrary();
  }).catch(e => toast('⚠ Not deleted: ' + e.message));
}
function resetLib() { brLoadLibrary().then(renderLibrary) }
/** Library card → the report itself, for today so far, without the date dialog. */
function brPreview(id) { guardOpen(() => { openTemplate(S.lib.find(x => x.id === id)); runReport(defaultCtx(S.tpl), 'Preview') }) }

/* ---------- library → Generate: pick a date (and the shift, when the report asks), get the Excel file ---------- */
function libGenerate(id) {
  const t = S.lib.find(x => x.id === id); if (!t) return;
  const today = defaultCtx(t).date, y = ymd(new Date(parseD(today).getTime() - DAY)), lm = ymd(new Date(parseD(today).getFullYear(), parseD(today).getMonth(), 0));
  const shift = t.mode !== 'format' && needsShift(t);
  modal(`<div class="mh"><h3>Generate report</h3><button class="btn ghost" onclick="closeModal()">✕</button></div><div class="mb">
    <div class="prec"><b>${esc(t.name)}</b><br>Filled with the plant data of the report date (plant day starts at ${esc(t.dayStart)}) and downloaded as Excel in this format.</div>
    <div class="tbtns"><button class="btn sm" onclick="$('#lgDate').value='${y}'">Yesterday</button><button class="btn sm" onclick="$('#lgDate').value='${today}'">Today (so far)</button><button class="btn sm" onclick="$('#lgDate').value='${lm}'">Last day of previous month</button></div>
    <div class="row2">${fldH('Report date', '<input type="date" id="lgDate" value="' + y + '" max="' + today + '">')}${shift ? fldH('Shift', '<select id="lgShift">' + t.shifts.map(x => `<option value="${esc(x.k)}">${esc(SHL(x.k))}</option>`).join('') + '</select>') : '<div></div>'}</div>
    <div id="lgMsg" class="fmsg inf hidden" style="font-family:inherit"></div>
  </div><div class="mft"><span class="sp"></span><button class="btn" onclick="closeModal()">Cancel</button><button class="btn" id="lgPrev" onclick="brLibRun('${id}',true)">▦ Preview</button><button class="btn pri" id="lgGo" onclick="brLibRun('${id}',false)">⬇ Download Excel</button></div>`);
}
const brSleep = ms => new Promise(r => setTimeout(r, ms));
async function brLibRun(id, preview) {
  const t = S.lib.find(x => x.id === id), d = defaultCtx(t);
  const ctx = { date: $('#lgDate').value || d.date, shift: $('#lgShift') ? $('#lgShift').value : d.shift, from: '', to: '' };
  if (preview) { closeModal(); guardOpen(() => { openTemplate(clone(t)); runReport(ctx, 'Manual') }); return }
  const go = $('#lgGo'), msg = $('#lgMsg');
  go.disabled = $('#lgPrev').disabled = true; go.textContent = 'Reading plant data…';
  // Work on a copy, off screen: whatever is open in the Builder is put back untouched.
  const keep = { tpl: S.tpl, run: S.run, ctx: S.ctx, fsheet: S.fsheet };
  try {
    const tpl = clone(t);
    brDropBlankLinkedOverrides(tpl);
    if (tpl.tags) Object.entries(tpl.tags).forEach(([k, o]) => ensureTag(k, o.name, o.unit));
    if (tpl.file) tpl.file.name = tpl.name.replace(/[^\w\- ]+/g, ' ').trim().replace(/\s+/g, '_') + '.xlsx';
    NOW = Date.now(); FCACHE.clear();
    S.tpl = tpl; S.ctx = ctx;
    const build = () => { if (tpl.mode === 'format') S.run = { fmt: true, tpl, ctx: { ...ctx }, at: Date.now(), si: 0, ms: 0, grid: fmtGrid(tpl, ctx) }; else { S.run = buildRun(tpl, ctx); S.run.matrix = buildMatrix(S.run); S.run.at = Date.now(); S.run.ms = 0 } };
    // First pass queues every linked cell; a formula over fetched values can queue more, so repeat until nothing is waiting.
    for (let pass = 0; pass < 8; pass++) { build(); if (!BR_PEND.size && !brInflight) break; while (BR_PEND.size || brInflight) await brSleep(120) }
    build();
    if (tpl.mode === 'format') await fmtExportXlsx(); else exportXlsx();
    S.runs.unshift({ id: uid('r'), tplId: t.id, tpl: t.name, at: Date.now(), label: ctxLabel(ctx, tpl), by: BR_ME || 'Manual', formats: 'xlsx', status: 'Exported' }); persist();
    closeModal();
  } catch (e) {
    go.disabled = $('#lgPrev').disabled = false; go.textContent = '⬇ Download Excel';
    msg.classList.remove('hidden'); msg.className = 'fmsg err'; msg.textContent = 'Could not generate: ' + e.message;
  } finally {
    Object.assign(S, keep);
    if (S.view === 'library') renderLibrary();
  }
}

/* ---------- theme: follows the dashboard's dark / light switch ---------- */
function brTheme(t) { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light' }
brTheme(BR && BR.theme ? BR.theme() : 'dark');

/* ---------- library heading: the mill's ---------- */
const brRenderLibrary = renderLibrary;
renderLibrary = function () {
  brRenderLibrary();
  const h = $('#libPage h2'); if (h && BR_LINES.length) h.textContent = 'Reports · ' + brLine();
};

async function brLoadLibrary() {
  const j = await brApi('/templates');
  S.lib = j.templates || [];
  S.runs = (j.runs || []).map(r => ({ ...r, by: r.by || '—', _sent: 1 }));
}

/* ---------- boot ---------- */
async function brBoot() {
  const box = $('#brBoot');
  box.classList.remove('hidden');
  box.innerHTML = '<div><b>Loading reports…</b>Reading this mill’s sources (Influx, forms, ERP, dashboard KPIs) and the saved templates. The first time after a restart this takes about half a minute.</div>';
  try {
    const cfg = await brApi('/config');
    brApplyConfig(cfg);
    brApplyCatalogue(await brApi('/catalogue'));
    await brLoadLibrary();
    S.cat.asset = S.pick.asset = brLine();
    setView('library');
    box.classList.add('hidden');
    // Periods are worked out on this computer's clock; the plant runs on India time.
    if (new Date().getTimezoneOffset() !== -330) toast('⚠ This computer is not on India time (IST). Shift and day windows will be off until it is.');
    const missing = Object.entries(BR_ERRORS);
    if (missing.length) toast('⚠ Some sources are not listed: ' + missing.map(([k, v]) => k + ' — ' + v).join('; ').slice(0, 200));
  } catch (e) {
    box.innerHTML = `<div><b>Reports could not be loaded</b>${esc(e.message)}<br><br><button class="btn pri" onclick="brBoot()">Try again</button></div>`;
  }
}
// Opening a template points the source lists at this mill, and drops empty values typed over linked cells.
openTemplate = (function (orig) {
  return function (t) {
    S.cat.asset = S.pick.asset = brLine();
    const r = orig.apply(this, arguments);
    if (!S.tpl) return r;
    const dropped = brDropBlankLinkedOverrides(S.tpl);
    if (dropped) {
      if (S.view === 'builder') { renderTop(); refreshSheet(); renderInspector() }
      toast(dropped + ' linked cell' + (dropped === 1 ? '' : 's') + ' had an empty value typed over the data – the data shows again. Save to keep it.');
    }
    return r;
  };
})(openTemplate);

/* ---------- edit any cell of a format, Excel-style (as Pellet) ----------
   Double-click, F2 / Enter, or just start typing: edit right in the cell. Text, a number, or an
   =formula; Enter keeps it and moves down, Tab moves right, Esc cancels. On a linked cell what is
   typed replaces the data in that one cell (an override) — "Back to linked value" undoes it. A cell
   inside a linked table can be given its own source ("Link this cell on its own"). */
const brFmtDesign = () => S.tpl && S.tpl.mode === 'format' && S.view === 'builder' && S.tab === 'design';
const brOneCell = () => { if (!S.fs) return null; const n = fNorm(S.fs); return n.r1 === n.r2 && n.c1 === n.c2 ? n : null };
let brEd = null;
function brCloseEditor(keep, move) {
  const ed = brEd; if (!ed) return; brEd = null;
  const v = ed.input.value; ed.input.remove();
  if (keep && v !== ed.orig) { const fx = $('#fx'); fx.value = v; S.fxOrig = ed.orig; fmtCommit() }
  if (move) fmtMove(move[0], move[1]);
}
function brOpenEditor(seed) {
  const n = brOneCell(); if (!n || !brFmtDesign()) return;
  brCloseEditor(true);
  const td = document.querySelector(`#wrap td.xc[data-r="${n.r1}"][data-c="${n.c1}"]`); if (!td) return;
  td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const rc = td.getBoundingClientRect(), info = fmtCellInfo();
  const orig = info.val == null ? '' : String(info.val);
  const input = document.createElement('input');
  input.className = 'br-celled';
  input.value = seed != null ? seed : orig;
  input.placeholder = info.ph || '';
  input.title = (info.scope ? info.scope + ' — ' : '') + 'Enter keeps it · Tab moves right · Esc cancels';
  Object.assign(input.style, {
    position: 'fixed', left: rc.left + 'px', top: rc.top + 'px', width: Math.max(rc.width, 140) + 'px', height: Math.max(rc.height, 24) + 'px',
    zIndex: 9999, boxSizing: 'border-box', border: '2px solid #2f80ed', borderRadius: '2px', padding: '0 6px',
    font: '13px system-ui, sans-serif', background: '#fff', color: '#111', outline: 'none', boxShadow: '0 2px 10px rgba(0,0,0,.25)',
  });
  document.body.appendChild(input);
  brEd = { input, orig };
  input.focus();
  if (seed == null) input.select(); else input.setSelectionRange(input.value.length, input.value.length);
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); brCloseEditor(true, [e.shiftKey ? -1 : 1, 0]) }
    else if (e.key === 'Tab') { e.preventDefault(); brCloseEditor(true, [0, e.shiftKey ? -1 : 1]) }
    else if (e.key === 'Escape') { e.preventDefault(); brCloseEditor(false) }
  });
  input.addEventListener('blur', () => { if (brEd && brEd.input === input) brCloseEditor(true) });
}
document.addEventListener('scroll', () => brEd && brCloseEditor(true), true);
W.addEventListener('dblclick', e => { const td = e.target.closest('td.xc'); if (td && brFmtDesign()) { e.preventDefault(); brOpenEditor() } });
document.addEventListener('keydown', e => {
  if (brEd || !brFmtDesign() || !brOneCell() || !$('#modal').classList.contains('hidden')) return;
  const ae = document.activeElement; if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); brOpenEditor(); return }
  if (e.key.length === 1) { e.preventDefault(); e.stopImmediatePropagation(); brOpenEditor(e.key) }
}, true);

/** A cell of a linked table, given its own link with the same source and the same time window. */
function brOwnLink(k) {
  const [s, rc] = k.split('|'), [r, c] = rc.split(',').map(Number);
  const bd = fmtBound(S.tpl)[+s].get(rc); if (!bd || bd.b == null || !bd.x || !bd.x.src) return;
  const { row, col, src } = bd.x, b = S.tpl.blocks[bd.b];
  let per = { per: 'day' };
  if (row.kind === 'time') {
    const times = b.rows.filter(y => y.kind === 'time'), i = times.indexOf(row), nx = times[i + 1];
    const mins = y => y.h * 60 + y.m, gap = nx ? ((mins(nx) - mins(row) + 1440) % 1440) || 60 : 60;
    const end = (mins(row) + Math.min(gap, 720)) % 1440;
    per = { per: 'time', from: pad(row.h) + ':' + pad(row.m), to: pad(Math.floor(end / 60)) + ':' + pad(end % 60) };
  } else if (row.kind === 'shift' || col.kind === 'shift') per = { per: row.kind === 'shift' ? row.key : col.key };
  else if (row.kind === 'day') per = { per: 'dom', dom: row.key };
  else if (row.kind === 'per') per = { per: row.key };
  snap();
  S.tpl.cellBinds[k] = src.type === 'tag'
    ? { type: 'tag', tag: src.tag, agg: src.agg || (CAT[src.tag] || {}).agg || 'avg', ...per }
    : { type: 'lab', form: src.form, field: src.field, group: src.group || null, agg: ((LABF[src.form] || {}).fields || {})[src.field] && LABF[src.form].fields[src.field].text ? 'last' : 'avg', ...per };
  if (S.tpl.edits) delete S.tpl.edits[k];
  fmtCellLabel(k); changed();
  toast('Cell ' + colName(c) + (r + 1) + ' now has its own link – change it in Properties');
}
function brUndoOverride(k) { if (!S.tpl.edits || !S.tpl.edits[k]) return; snap(); delete S.tpl.edits[k]; changed(); toast('Back to the linked value') }
function brUnlinkCell(k) { if (!S.tpl.cellBinds[k]) return; snap(); delete S.tpl.cellBinds[k]; changed(); toast('Cell unlinked – it keeps the text of your format') }
const brFmtInspector = fmtInspector;
fmtInspector = function () {
  const r = brFmtInspector.apply(this, arguments);
  try {
    const n = brOneCell(), box = $('#inspPane .ins');
    if (!n || !box || !brFmtDesign()) return r;
    const k = n.s + '|' + n.r1 + ',' + n.c1, rc = n.r1 + ',' + n.c1, t = S.tpl;
    const bd = fmtBound(t)[n.s].get(rc), edit = t.edits && t.edits[k], own = t.cellBinds[k];
    const inArea = bd && bd.b != null && bd.x && bd.x.src && !own;
    const btn = (on, label, tip) => `<button class="btn sm" style="margin:4px 6px 0 0" title="${esc(tip)}" onclick="${on}">${label}</button>`;
    let h = `<div class="box br-thiscell"><div class="bt">This cell · ${colName(n.c1)}${n.r1 + 1}</div>`;
    h += `<div class="prec">${edit ? '<b>Your override:</b> ' + esc(edit.f != null ? '=' + edit.f : String(edit.v ?? '')) + (inArea || own ? ' — replaces the linked data here.' : '')
      : own ? 'Linked on its own – change the source and time window below.'
      : inArea ? 'Part of “' + esc(t.blocks[bd.b].title) + '”: ' + esc(srcLabel(bd.x.src)) + '.'
      : 'Text of your format. Type to change it.'}</div>`;
    h += btn('brOpenEditor()', '✎ Edit in cell', 'Or double-click the cell / just start typing');
    if (inArea) h += btn(`brOwnLink('${k}')`, '🔗 Link this cell on its own', 'Give only this cell its own source, then pick form, column and time in Properties');
    if (edit && (inArea || own || bd)) h += btn(`brUndoOverride('${k}')`, '↺ Back to linked value', 'Remove what was typed here');
    if (own) h += btn(`brUnlinkCell('${k}')`, '✕ Unlink cell', 'Stop filling this cell with data');
    h += `<div class="prec" style="margin-top:6px">Double-click any cell, or select it and type. Enter keeps it · Tab moves right · Esc cancels · Delete clears.</div></div>`;
    box.insertAdjacentHTML('afterbegin', h);
  } catch (e) { console.warn('cell box:', e) }
  return r;
};

/* ---------- blank overrides on linked cells (as Pellet, 4 Dec 2026) ----------
   Delete on a linked cell used to store an empty override, and an override wins over the data,
   so the cell printed empty every day. An empty override on a linked cell is ignored when a report
   opens or runs, and Delete only removes what was typed there. */
function brDropBlankLinkedOverrides(t) {
  if (!t || t.mode !== 'format' || !t.edits) return 0;
  const bound = fmtBound(t);
  let n = 0;
  for (const [k, e] of Object.entries(t.edits)) {
    if (!e || e.f != null || (e.v !== '' && e.v != null)) continue;
    const [s, rc] = k.split('|');
    if (bound[+s] && bound[+s].has(rc)) { delete t.edits[k]; n++ }
  }
  return n;
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return;
  if (brEd || !brFmtDesign() || !S.fs || !S.tpl.file || !$('#modal').classList.contains('hidden')) return;
  const ae = document.activeElement; if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const t = S.tpl, n = fNorm(S.fs), bound = fmtBound(t)[n.s];
  let cleared = 0, kept = 0;
  snap();
  t.edits = t.edits || {};
  for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) {
    const k = n.s + '|' + r + ',' + c;
    if (t.edits[k]) { delete t.edits[k]; cleared++; continue }
    if (bound.has(r + ',' + c)) { kept++; continue }
    const cell = t.sheets[n.s].cells[r + ',' + c];
    if (!cell || cell.f != null || cell.v == null || cell.v === '') continue;
    if (t.file) t.edits[k] = { v: '' }; else delete t.sheets[n.s].cells[r + ',' + c];
    cleared++;
  }
  changed();
  if (kept && !cleared) toast('Linked cell' + (kept === 1 ? '' : 's') + ' keep their data – use “Unlink” in Properties to stop it, or type over it');
}, true);

/* ---------- decimals: a form column with more than two keeps them in the preview and the Excel file (as Pellet) ---------- */
function brDecMap(t) {
  const m = new Map();
  if (!t || t.mode !== 'format') return m;
  const dec = (form, field) => { const f = LABF[form] && LABF[form].fields[field]; return f && f.d > 2 ? f.d : 0 };
  for (const b of t.blocks || []) for (const x of blockTargets(t, b)) {
    const src = x.src || {}; const d = src.type === 'lab' ? dec(src.form || b.form, src.field) : 0;
    if (d) m.set(b.sheet + '|' + x.r + ',' + x.c, d);
  }
  for (const [k, cb] of Object.entries(t.cellBinds || {})) if (cb.type === 'lab') { const d = dec(cb.form, cb.field); if (d) m.set(k, d) }
  return m;
}
let BR_CELL = null, BR_DEC = new Map();
fmtGrid = (function (orig) {
  return function (tpl, ctx) {
    const g = orig.apply(this, arguments);
    BR_DEC = brDecMap(tpl);
    const val = g.val;
    g.val = function (si, r, c) { BR_CELL = si + '|' + r + ',' + c; return val.apply(this, arguments) };
    return g;
  };
})(fmtGrid);
fmtFmtVal = (function (orig) {
  return function (v) {
    const d = BR_CELL && BR_DEC.get(BR_CELL);
    if (d && typeof v === 'number' && isFinite(v)) return v.toFixed(d);
    return orig.apply(this, arguments);
  };
})(fmtFmtVal);

brBoot();
