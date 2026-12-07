'use client';

/**
 * HSM costing on Condition Analytics — the plant's own conversion cost sheet ("2026 Costing - SEP26.xlsx"; the user,
 * 7 Dec 2026), replacing the CA inputs on HSM: three cards (Conversion cost = the sheet's Total variable cost, Power
 * cost, Total expenses, each ₹ per MT of production), the sheet itself as a table, the month-by-month drill-down, and
 * Edit costing — the month's typed figures ("rate is self filled"), saved to the logbook (ca-inputs/hsm-costing).
 * Quantities come from the ERP log sheet and the Billet Heater Performance & Mill Power form (/api/hsm/costing).
 * The whole mill on every tab.
 */
import { useState } from 'react';
import DrillDrawer, { Stats } from '@/components/drill/DrillDrawer';
import SourceBox from '@/components/drill/SourceBox';
import KpiCard from '@/components/visualization/KpiCard';
import Panel from '@/components/Panel';
import { fixed } from '@/lib/num';
import {
  postJson, rangeUrl, useApi, type FormSaveResult, type HsmCostingKey, type HsmCostingReport, type HsmCostLine, type SavedHsmCosting,
} from '@/services/hsmApi';
import { useSelection } from '@/services/hsmProduction';
import '@/components/checklist/checklist.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** "Sep 2026", "Sep 2026, Oct 2026", "Jan 2026, Feb 2026 and 9 more". */
const list = (ms: string[]) => (ms.length <= 3 ? ms.map(monthName).join(', ') : `${ms.slice(0, 2).map(monthName).join(', ')} and ${ms.length - 2} more`);
const rs0 = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 0));
const rs2 = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 2));

export function useHsmCosting() {
  const { dates } = useSelection();
  const url = rangeUrl('/api/hsm/costing', dates);
  const s = useApi<HsmCostingReport>(url);
  const report = s.data && s.dataUrl === url ? s.data : null;
  return { report, loading: !s.data && !s.error, error: s.error };
}
export type HsmCostingView = ReturnType<typeof useHsmCosting>;

/** The card's line under the figure: what is missing, else nothing. */
function gap(r: HsmCostingReport | null, power: boolean): string | null {
  if (!r) return null;
  if (r.missing.length) return `Costing not filled · ${list(r.missing)}`;
  if (power && r.noPower.length) return `Power not filled · ${list(r.noPower)} — left out`;
  return null;
}

/** Conversion cost, Power cost, Total expenses — ₹ per MT; each opens the month-by-month drill-down. */
export function HsmCostingCards({ c, onOpen }: { c: HsmCostingView; onOpen: () => void }) {
  const t = c.report?.totals;
  const open = c.report ? { onOpen, openLabel: 'Costing month by month' } : {};
  const card = (label: string, v: number | null | undefined, note: string | null) => (
    <KpiCard label={label} value={v == null ? 'NA' : fixed(v, 2)} unit="₹/MT" series="prod" loading={c.loading}
      note="" noEntries={v == null ? (note ?? true) : false} where={v != null && note ? { name: note, when: '' } : null} {...open} />
  );
  const powerNote = c.report?.noPower.length ? `Power not filled · ${list(c.report.noPower)}` : null;
  return (
    <>
      {card('Conversion cost', t?.conversionPerMt, gap(c.report, true))}
      {card('Power cost', t?.powerPerMt, c.report?.missing.length ? gap(c.report, false) : powerNote)}
      {card('Total expenses', t?.totalPerMt, gap(c.report, true))}
    </>
  );
}

const SOURCE_TEXT: Record<HsmCostLine['source'], string> = { erp: 'ERP', form: 'Power form', typed: 'Typed' };

/** The plant's sheet: every row, the totals, and Edit costing. */
export function HsmCostingPanel({ c }: { c: HsmCostingView }) {
  const [edit, setEdit] = useState(false);
  const r = c.report;
  const t = r?.totals;
  const rows = (g: HsmCostLine['group']) => (r ? r.lines.filter((l) => l.group === g && l.key !== 'capex') : []);
  const capex = r?.lines.find((l) => l.key === 'capex');
  const months = !r ? '' : r.months.length === 1 ? monthName(r.months[0]!.month) : `${monthName(r.months[0]!.month)} – ${monthName(r.months[r.months.length - 1]!.month)}`;
  return (
    <Panel title="Conversion cost" sub={months ? `${months} · ₹ per MT of production` : undefined} className="rm-panel" bodyClass="rm-body"
      right={<button type="button" className="rm-plan-edit" aria-haspopup="dialog" onClick={() => setEdit(true)} title="The month's rates and costs">Edit costing</button>}>
      {!r ? <p className="v-na">{c.error ?? 'Loading…'}</p> : (
        <>
          {(r.missing.length > 0 || r.noPower.length > 0) && (
            <p className="v-warn hc-note">
              {r.missing.length > 0 && <>Costing not filled for {list(r.missing)} — Edit costing. </>}
              {r.noPower.length > 0 && <>Billet Heater &amp; Mill Power form has no entry for {list(r.noPower)}: power left out.</>}
            </p>
          )}
          <div className="pd-table-wrap">
            <table className="grid pd-table hc-table" aria-label="HSM conversion cost sheet">
              <thead><tr><th>Item</th><th className="r">Rate (₹)</th><th className="r">Quantity</th><th className="r">% · kWh/MT</th><th className="r">Cost (₹)</th><th className="r">₹/MT</th></tr></thead>
              <tbody>
                <tr className="hc-sec"><td colSpan={6}>Billets and losses</td></tr>
                {rows('material').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">{SOURCE_TEXT[l.source]}</span></td>
                    <td className="num r">{rs0(l.rate)}</td>
                    <td className="num r">{l.qty == null ? '—' : `${fixed(l.qty, 2)} MT`}</td>
                    <td className="num r">{l.pct == null ? '—' : `${fixed(l.pct, 2)} %`}</td>
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-total">
                  <td>Total billet consumed</td><td />
                  <td className="num r">{t?.billetConsumedMt == null ? '—' : `${fixed(t.billetConsumedMt, 2)} MT`}</td><td />
                  <td className="num r">{rs0(t?.materialRs)}</td><td />
                </tr>
                <tr className="hc-sec"><td colSpan={6}>Power · ₹ per kWh</td></tr>
                {rows('power').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">{SOURCE_TEXT[l.source]}</span></td>
                    <td className="num r">{rs2(l.rate)}</td>
                    <td className="num r">{l.qty == null ? <span className="v-na">not filled</span> : `${fixed(l.qty, 0)} kWh · ${fixed(l.mt, 2)} MT`}</td>
                    <td className="num r">{l.kwhPerMt == null ? '—' : fixed(l.kwhPerMt, 2)}</td>
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-total">
                  <td>Total power</td><td />
                  <td className="num r">{t?.powerKwh == null ? '—' : `${fixed(t.powerKwh, 0)} kWh`}</td>
                  <td className="num r">{t?.powerKwhPerMt == null ? '—' : fixed(t.powerKwhPerMt, 2)}</td>
                  <td className="num r">{rs0(t?.powerRs)}</td>
                  <td className="num r">{rs2(t?.powerPerMt)}</td>
                </tr>
                <tr className="hc-sec"><td colSpan={6}>Other costs</td></tr>
                {rows('other').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">{SOURCE_TEXT[l.source]}</span></td>
                    <td className="num r">{rs0(l.rate)}</td>
                    <td className="num r">{l.qty == null ? '—' : `${fixed(l.qty, 2)} MT`}</td><td />
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-total hc-key">
                  <td>Conversion cost <span className="hc-src">total variable cost</span></td><td /><td /><td />
                  <td className="num r">{rs0(t?.variableRs)}</td>
                  <td className="num r">{rs2(t?.conversionPerMt)}</td>
                </tr>
                <tr className="hc-total">
                  <td>Total expenses</td><td /><td /><td />
                  <td className="num r">{rs0(t?.totalRs)}</td>
                  <td className="num r">{rs2(t?.totalPerMt)}</td>
                </tr>
                {capex && (
                  <tr>
                    <td><b>{capex.label}</b> <span className="hc-src">Typed · not in the totals</span></td><td /><td /><td />
                    <td className="num r">{rs0(capex.rs)}</td>
                    <td className="num r">{rs2(capex.rsPerMt)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
      <HsmCostingInputs open={edit} onClose={() => setEdit(false)} />
    </Panel>
  );
}

const FORMULA = [
  'Each row = quantity × rate (₹); ₹/MT = the row\'s ₹ ÷ production — as the plant\'s costing sheet',
  'Total billet consumed = production + burning loss + miss roll + side trimming + end cut + reject; % = row ÷ that total',
  'Power ₹ = kWh × the power rate; kWh/MT = kWh ÷ the row\'s MT; total power kWh/MT and power ₹/MT ÷ the form\'s mill power MT (the tonnes the kWh are for — the sheet\'s production)',
  'Conversion cost ₹/MT = (losses + other costs) ÷ production + power ₹/MT',
  'Conversion cost = the sheet\'s Total variable cost: losses + power + spares & stores + roll + salary + contract workers + recoiler, ÷ production',
  'Total expenses = production ₹ + conversion cost ₹, ÷ production. Capex is shown, not added (as the sheet)',
  'Recoiler ₹ = MT recoiled × rate, ÷ production like every row; reject\'s ₹ in the ₹ total; side trimming % ÷ total billet — the sheet\'s three slips fixed (the user, 7 Dec 2026)',
  'Part of a month: ERP and power-form quantities for its days, the month\'s rates, typed MT and ₹ by the share of the month\'s days; several months: ₹ and MT added up, ÷ the period\'s production',
  'A month without a power entry: its power rows "not filled", left out of the totals. The whole mill on every tab',
];

export function HsmCostingDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: HsmCostingView }) {
  const r = c.report;
  const t = r?.totals;
  return (
    <DrillDrawer open={open} onClose={onClose} title="Conversion cost" sub="HSM · ₹ per MT of production · month by month"
      loading={c.loading} error={c.error} hasData={!!r}>
      {r && t && (
        <>
          <Stats items={[
            { label: 'Conversion cost', value: t.conversionPerMt == null ? 'NA' : fixed(t.conversionPerMt, 2), unit: '₹/MT', tone: t.conversionPerMt == null ? 'v-na' : undefined },
            { label: 'Power cost', value: t.powerPerMt == null ? 'NA' : fixed(t.powerPerMt, 2), unit: '₹/MT', tone: t.powerPerMt == null ? 'v-na' : undefined },
            { label: 'Total expenses', value: t.totalPerMt == null ? 'NA' : fixed(t.totalPerMt, 2), unit: '₹/MT', tone: t.totalPerMt == null ? 'v-na' : undefined },
            { label: 'Production', value: t.productionMt == null ? 'NA' : fixed(t.productionMt, 2), unit: 'MT · ERP' },
          ]} />
          <div className="pd-table-wrap">
            <table className="grid pd-table" aria-label="Costing month by month">
              <thead><tr><th>Month</th><th>Days</th><th className="r">Production (MT)</th><th className="r">Power (₹/MT)</th><th className="r">Conversion (₹/MT)</th><th className="r">Total expenses (₹/MT)</th><th>Costing</th><th>Power form</th></tr></thead>
              <tbody>
                {r.months.map((m) => (
                  <tr key={m.month}>
                    <td><b>{monthName(m.month)}</b></td>
                    <td>{m.from.slice(8)}–{m.to.slice(8)}</td>
                    <td className="num r">{rs2(m.totals.productionMt)}</td>
                    <td className="num r">{rs2(m.totals.powerPerMt)}</td>
                    <td className="num r">{rs2(m.totals.conversionPerMt)}</td>
                    <td className="num r">{rs2(m.totals.totalPerMt)}</td>
                    <td className={m.inputs ? undefined : 'v-warn'}>{m.inputs ? 'Saved' : 'Not filled'}</td>
                    <td className={m.powerDays ? undefined : 'v-warn'}>{m.powerDays ? `${m.powerDays} day${m.powerDays === 1 ? '' : 's'}` : 'Not filled'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SourceBox
            sources={[
              { name: 'ERP', rows: [['Table', 'ATTR_TRAN_DATA_HEAD / BODY, log sheet L6P (division S1)'], ['Field', 'PRODUCTION_MT, BLOSS_MT (burning loss), MISSROLL_MT, ENDCUT_MT, REJECT_MT — Online and Offline together']] },
              { name: 'Logbook', rows: [['Form', 'Electrical HSM → Billet Heater Performance & Mill Power'], ['Field', 'cold billet, hot billet and mill power — MT and kWh']] },
              { name: 'Dashboard', rows: [['Edit costing', 'the month\'s rates, side trimming MT, spares & stores, roll, salary, contract workers, recoiler MT and rate, capex — saved to the logbook (ca-inputs/hsm-costing)']] },
            ]}
            formula={FORMULA}
          />
        </>
      )}
    </DrillDrawer>
  );
}

/* ---------------------------------------------- Edit costing ---------------------------------------------- */

const FIELDS: { group: string; items: { key: HsmCostingKey; label: string }[] }[] = [
  { group: 'Rates · ₹ per MT', items: [
    { key: 'productionRate', label: 'Production' }, { key: 'burningLossRate', label: 'Burning loss' },
    { key: 'missRollRate', label: 'Miss roll' }, { key: 'sideTrimmingRate', label: 'Side trimming' },
    { key: 'endCutRate', label: 'End cut' }, { key: 'rejectRate', label: 'Reject' },
  ] },
  { group: 'Power', items: [{ key: 'powerRate', label: 'Power rate (₹ per kWh)' }] },
  { group: 'Quantities not in the ERP', items: [
    { key: 'sideTrimmingMt', label: 'Side trimming (MT)' }, { key: 'recoilerMt', label: 'Recoiler — MT recoiled' },
    { key: 'recoilerRate', label: 'Recoiler rate (₹ per MT)' },
  ] },
  { group: 'Costs for the month · ₹', items: [
    { key: 'sparesRs', label: 'Spares & stores' }, { key: 'rollRs', label: 'Roll' }, { key: 'salaryRs', label: 'Salary to employees' },
    { key: 'contractRs', label: 'Contract workers' }, { key: 'capexRs', label: 'Capex (recoiler units)' },
  ] },
];
const KEYS = FIELDS.flatMap((g) => g.items.map((i) => i.key));
const thisMonth = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);
const prevMonth = (m: string) => {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};
const r2 = (v: number) => String(Math.round(v * 100) / 100);

function HsmCostingInputs({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [month, setMonth] = useState(thisMonth);
  const [values, setValues] = useState<Record<string, string>>({});
  const url = open ? `/api/forms/hsm/costing?month=${month}` : null;
  const s = useApi<SavedHsmCosting>(url);
  const saved = s.data && s.dataUrl === url ? s.data : null;
  // A month not saved yet opens on the month before's figures — rates rarely change.
  const prevUrl = open && saved && !saved.saved ? `/api/forms/hsm/costing?month=${prevMonth(month)}` : null;
  const p = useApi<SavedHsmCosting>(prevUrl);
  const prev = p.data && p.dataUrl === prevUrl ? p.data : null;
  const [filledFor, setFilledFor] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: 'saving' | 'saved' | 'error'; text: string } | null>(null);

  // Filled once per month, when its figures (or the month before's) arrive — never over what is being typed.
  const ready = saved && (saved.saved || prev || p.error);
  if (filledFor !== month && (ready || s.error)) {
    const src = saved?.saved ? saved : prev?.saved ? prev : null;
    setValues(Object.fromEntries(KEYS.map((k) => [k, src?.values[k] == null ? '' : r2(src.values[k]!)])));
    setFrom(!saved?.saved && prev?.saved ? prev.month : null);
    setFilledFor(month);
    setStatus(null);
  }

  const save = async () => {
    const empty = KEYS.filter((k) => (values[k] ?? '').trim() === '' || !Number.isFinite(Number(values[k])) || Number(values[k]) < 0);
    if (empty.length) { setStatus({ kind: 'error', text: `Fill every field with a number (0 if none) — ${empty.length} left.` }); return; }
    setStatus({ kind: 'saving', text: 'Saving…' });
    try {
      await postJson<FormSaveResult>('/api/forms/hsm/costing', { month, values: Object.fromEntries(KEYS.map((k) => [k, Number(values[k])])) });
      setFrom(null);
      setStatus({ kind: 'saved', text: `Saved for ${monthName(month)}. The costing updates within a minute.` });
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  };

  return (
    <DrillDrawer open={open} onClose={onClose} title="HSM · Edit costing" sub="The plant's costing sheet — one month at a time"
      loading={!!url && !s.data && !s.error} error={s.error} hasData>
      <div className="ck-form">
        <div className="ck-grid ck-grid--wide">
          <label className="ck-f"><span>Month</span>
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </label>
        </div>
        {from && <p className="v-warn hc-note">Not saved for {monthName(month)} yet — filled from {monthName(from)}. Check and save.</p>}
        {FIELDS.map((g) => (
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
        <p className="hc-note">Production, burning loss, miss roll, end cut and reject come from the ERP; power MT and kWh from the Billet Heater &amp; Mill Power form.</p>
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
