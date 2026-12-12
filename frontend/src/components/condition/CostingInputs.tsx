'use client';

/**
 * Edit costing — one month's typed figures of a mill's own conversion cost sheet (HSM, RMD, LSM, RMS; the user, 7 / 12 Dec 2026),
 * saved by the dashboard to the logbook (POST /api/forms/<mill>/costing). Opens on the month as saved; a month not
 * saved yet opens on the month before's figures (rates rarely change), flagged to check. Every field needs a number.
 */
import { useState } from 'react';
import DrillDrawer from '@/components/drill/DrillDrawer';
import { postJson, useApi, type FormSaveResult, type SavedCosting } from '@/services/hsmApi';
import '@/components/checklist/checklist.css';

export interface CostingFieldGroup<K extends string> { group: string; items: { key: K; label: string }[] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const thisMonth = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);
const prevMonth = (m: string) => {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};
const r2 = (v: number) => String(Math.round(v * 100) / 100);

export default function CostingInputs<K extends string>({ open, onClose, mill, fields, note }: {
  open: boolean; onClose: () => void; mill: 'hsm' | 'rmd' | 'lsm' | 'rms'; fields: CostingFieldGroup<K>[]; note: string;
}) {
  const keys = fields.flatMap((g) => g.items.map((i) => i.key));
  const base = `/api/forms/${mill}/costing`;
  const [month, setMonth] = useState(thisMonth);
  const [values, setValues] = useState<Record<string, string>>({});
  const url = open ? `${base}?month=${month}` : null;
  const s = useApi<SavedCosting<K>>(url);
  const saved = s.data && s.dataUrl === url ? s.data : null;
  const prevUrl = open && saved && !saved.saved ? `${base}?month=${prevMonth(month)}` : null;
  const p = useApi<SavedCosting<K>>(prevUrl);
  const prev = p.data && p.dataUrl === prevUrl ? p.data : null;
  const [filledFor, setFilledFor] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'saving' | 'saved' | 'error'; text: string } | null>(null);

  // Filled once per month, when its figures (or the month before's) arrive — never over what is being typed.
  const ready = saved && (saved.saved || prev || p.error);
  if (filledFor !== month && (ready || s.error)) {
    const src = saved?.saved ? saved : prev?.saved ? prev : null;
    setValues(Object.fromEntries(keys.map((k) => [k, src?.values[k] == null ? '' : r2(src.values[k]!)])));
    setFrom(!saved?.saved && prev?.saved ? prev.month : null);
    setFilledFor(month);
    setStatus(null);
  }

  const save = async () => {
    const empty = keys.filter((k) => (values[k] ?? '').trim() === '' || !Number.isFinite(Number(values[k])) || Number(values[k]) < 0);
    if (empty.length) { setStatus({ kind: 'error', text: `Fill every field with a number (0 if none) — ${empty.length} left.` }); return; }
    setStatus({ kind: 'saving', text: 'Saving…' });
    try {
      await postJson<FormSaveResult>(base, { month, values: Object.fromEntries(keys.map((k) => [k, Number(values[k])])) });
      setFrom(null);
      setStatus({ kind: 'saved', text: `Saved for ${monthName(month)}. The costing updates within a minute.` });
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  };

  return (
    <DrillDrawer open={open} onClose={onClose} title={`${mill.toUpperCase()} · Edit costing`} sub="The plant's costing sheet — one month at a time"
      loading={!!url && !s.data && !s.error} error={s.error} hasData>
      <div className="ck-form">
        <div className="ck-grid ck-grid--wide">
          <label className="ck-f"><span>Month</span>
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </label>
        </div>
        {from && <p className="v-warn hc-note">Not saved for {monthName(month)} yet — filled from {monthName(from)}. Check and save.</p>}
        {fields.map((g) => (
          <section className="ck-group" key={g.group} aria-label={g.group}>
            <div className="ck-group-head"><h3 className="rm-k">{g.group}</h3></div>
            <div className="ck-grid ck-grid--wide">
              {g.items.map((f) => (
                <label className="ck-f" key={f.key}>
                  <span>{f.label}</span>
                  <input type="number" min={0} step="0.01" inputMode="decimal" value={values[f.key] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
                </label>
              ))}
            </div>
          </section>
        ))}
        <p className="hc-note">{note}</p>
        <div className="ck-actions">
          <button type="button" className="ck-save" onClick={save} disabled={status?.kind === 'saving'}>Save costing</button>
          {status
            ? <span role="status" className={status.kind === 'error' ? 'ck-msg-error' : undefined}>{status.text}</span>
            : <span>{saved?.saved ? `Last saved${saved.savedBy ? ` by ${saved.savedBy}` : ''}${saved.savedAt ? ` · ${saved.savedAt.slice(0, 10)}` : ''}.` : 'Not saved for this month yet.'}</span>}
        </div>
      </div>
    </DrillDrawer>
  );
}
