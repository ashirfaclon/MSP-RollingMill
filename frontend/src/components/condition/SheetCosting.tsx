'use client';

/**
 * LSM and RMS costing on Condition Analytics — each mill's own costing sheet (LSM: "EBIDITA & CONVERSION COST NOV
 * LSM.xls", RMS: "Cost Sheet RMS Main.xlsx"; the user, 12 Dec 2026), replacing the CA inputs as on HSM and RMD: three
 * cards (Conversion cost, Power cost, Losses cost, each ₹ per MT of production), the sheet itself as a table, the
 * month-by-month drill-down, and Edit costing — the month's typed figures, saved to the logbook
 * (ca-inputs/<mill>-costing). Quantities come from the ERP log sheet and the mill's power form (/api/<mill>/costing).
 * What differs per mill (its rows' sources, formulas, Edit costing fields) is its SheetMillConfig (LsmCosting.tsx,
 * RmsCosting.tsx).
 */
import { useState } from 'react';
import SkeletonTable from '@/components/visualization/SkeletonTable';
import DrillDrawer, { Stats } from '@/components/drill/DrillDrawer';
import SourceBox from '@/components/drill/SourceBox';
import KpiCard from '@/components/visualization/KpiCard';
import Panel from '@/components/Panel';
import { fixed } from '@/lib/num';
import { rangeUrl, useApi, type SheetCostingReport, type SheetCostLine } from '@/services/hsmApi';
import CostingInputs, { monthName, type CostingFieldGroup } from './CostingInputs';
import { useSelection } from '@/services/hsmProduction';

export type SheetMill = 'lsm' | 'rms';
export interface SheetMillConfig {
  mill: SheetMill;
  /** The mill's power form, as the plant names it. */
  powerForm: string;
  sources: { name: string; rows: [string, string][] }[];
  formula: string[];
  fields: CostingFieldGroup<string>[];
  note: string;
}

const list = (ms: string[]) => (ms.length <= 3 ? ms.map(monthName).join(', ') : `${ms.slice(0, 2).map(monthName).join(', ')} and ${ms.length - 2} more`);
const rs0 = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 0));
const rs2 = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 2));

export function useSheetCosting(mill: SheetMill) {
  const { dates } = useSelection();
  const url = rangeUrl(`/api/${mill}/costing`, dates);
  const s = useApi<SheetCostingReport<Record<string, number>>>(url);
  const report = s.data && s.dataUrl === url ? s.data : null;
  return { report, loading: !s.data && !s.error, error: s.error };
}
export type SheetCostingView = ReturnType<typeof useSheetCosting>;

/** "29 of 30 days in Nov 2026", "no entry in Jan 2026, Feb 2026 and 7 more" — the power the costing counts is short by the days missing. */
const powerGapText = (r: SheetCostingReport<unknown>) => {
  const none = r.powerGaps.filter((g) => g.powerDays === 0).map((g) => g.month);
  const part = r.powerGaps.filter((g) => g.powerDays > 0).map((g) => `${g.powerDays} of ${g.days} days in ${monthName(g.month)}`);
  return [...(none.length ? [`no entry in ${list(none)}`] : []), ...part].join(', ');
};

/** Conversion cost, Power cost, Losses cost — ₹ per MT; each opens the month-by-month drill-down. */
export function SheetCostingCards({ c, onOpen }: { c: SheetCostingView; onOpen: () => void }) {
  const r = c.report;
  const t = r?.totals;
  const open = r ? { onOpen, openLabel: 'Costing month by month' } : {};
  const missing = r?.missing.length ? `Costing not filled · ${list(r.missing)}` : null;
  const power = r?.powerGaps.length ? `Power form: ${powerGapText(r)}` : null;
  const card = (label: string, v: number | null | undefined, note: string | null) => (
    <KpiCard label={label} value={v == null ? 'NA' : fixed(v, 2)} unit="₹/MT" series="prod" loading={c.loading}
      note="" noEntries={v == null ? (note ?? true) : false} where={v != null && note ? { name: note, when: '' } : null} {...open} />
  );
  return (
    <>
      {card('Conversion cost', t?.conversionPerMt, missing ?? power)}
      {card('Power cost', t?.powerPerMt, missing ?? power)}
      {card('Losses cost', t?.lossPerMt, missing)}
    </>
  );
}

const SOURCE_TEXT: Record<SheetCostLine['source'], string> = { erp: 'ERP', form: 'Power form', typed: 'Typed' };

/** The plant's sheet: every row, the totals, and Edit costing. */
export function SheetCostingPanel({ c, cfg }: { c: SheetCostingView; cfg: SheetMillConfig }) {
  const [edit, setEdit] = useState(false);
  const r = c.report;
  const t = r?.totals;
  const rows = (g: SheetCostLine['group']) => (r ? r.lines.filter((l) => l.group === g) : []);
  const months = !r ? '' : r.months.length === 1 ? monthName(r.months[0]!.month) : `${monthName(r.months[0]!.month)} – ${monthName(r.months[r.months.length - 1]!.month)}`;
  const MILL = cfg.mill.toUpperCase();
  return (
    <Panel title="Conversion cost" sub={months ? `${months} · ₹ per MT of production` : undefined} className="rm-panel" bodyClass="rm-body"
      right={<button type="button" className="rm-plan-edit" aria-haspopup="dialog" onClick={() => setEdit(true)} title="The month's rates and costs">Edit costing</button>}>
      {!r ? (c.error ? <p className="v-na">{c.error}</p> : <SkeletonTable rows={14} cols={4} label="Loading the conversion cost" />) : (
        <>
          {(r.missing.length > 0 || r.powerGaps.length > 0) && (
            <p className="v-warn hc-note">
              {r.missing.length > 0 && <>Costing not filled for {list(r.missing)} — Edit costing. </>}
              {r.powerGaps.length > 0 && <>{cfg.powerForm}: {powerGapText(r)} — power counts the days filled.</>}
            </p>
          )}
          <div className="pd-table-wrap">
            <table className="grid pd-table hc-table" aria-label={`${MILL} conversion cost sheet`}>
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
                    <td className="num r">{l.qty == null ? <span className="v-na">not filled</span> : `${fixed(l.qty, 0)} kWh`}</td>
                    <td className="num r">{l.kwhPerMt == null ? '—' : fixed(l.kwhPerMt, 2)}</td>
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-sec"><td colSpan={6}>Other costs</td></tr>
                {rows('other').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">{SOURCE_TEXT[l.source]}{l.rate != null ? ' · ₹ per MT' : ''}</span></td>
                    <td className="num r">{l.rate == null ? '—' : rs2(l.rate)}</td><td /><td />
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-total hc-key">
                  <td>Conversion cost <span className="hc-src">losses + power + other costs</span></td><td /><td /><td />
                  <td className="num r">{rs0(t?.conversionRs)}</td>
                  <td className="num r">{rs2(t?.conversionPerMt)}</td>
                </tr>
                <tr className="hc-total">
                  <td>Total expenses <span className="hc-src">billet + conversion cost</span></td><td /><td /><td />
                  <td className="num r">{rs0(t?.totalRs)}</td>
                  <td className="num r">{rs2(t?.totalPerMt)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
      <CostingInputs mill={cfg.mill} open={edit} onClose={() => setEdit(false)} fields={cfg.fields} note={cfg.note} />
    </Panel>
  );
}

export function SheetCostingDrawer({ open, onClose, c, cfg }: { open: boolean; onClose: () => void; c: SheetCostingView; cfg: SheetMillConfig }) {
  const r = c.report;
  const t = r?.totals;
  return (
    <DrillDrawer open={open} onClose={onClose} title="Conversion cost" sub={`${cfg.mill.toUpperCase()} · ₹ per MT of production · month by month`}
      loading={c.loading} error={c.error} hasData={!!r}>
      {r && t && (
        <>
          <Stats items={[
            { label: 'Conversion cost', value: t.conversionPerMt == null ? 'NA' : fixed(t.conversionPerMt, 2), unit: '₹/MT', tone: t.conversionPerMt == null ? 'v-na' : undefined },
            { label: 'Power cost', value: t.powerPerMt == null ? 'NA' : fixed(t.powerPerMt, 2), unit: '₹/MT', tone: t.powerPerMt == null ? 'v-na' : undefined },
            { label: 'Losses cost', value: t.lossPerMt == null ? 'NA' : fixed(t.lossPerMt, 2), unit: '₹/MT', tone: t.lossPerMt == null ? 'v-na' : undefined },
            { label: 'Production', value: t.productionMt == null ? 'NA' : fixed(t.productionMt, 2), unit: 'MT · ERP' },
          ]} />
          <div className="pd-table-wrap">
            <table className="grid pd-table" aria-label="Costing month by month">
              <thead><tr><th>Month</th><th>Days</th><th className="r">Production (MT)</th><th className="r">Losses (₹/MT)</th><th className="r">Power (₹/MT)</th><th className="r">Conversion (₹/MT)</th><th>Costing</th><th>Power form</th></tr></thead>
              <tbody>
                {r.months.map((m) => (
                  <tr key={m.month}>
                    <td><b>{monthName(m.month)}</b></td>
                    <td>{m.from.slice(8)}–{m.to.slice(8)}</td>
                    <td className="num r">{rs2(m.totals.productionMt)}</td>
                    <td className="num r">{rs2(m.totals.lossPerMt)}</td>
                    <td className="num r">{rs2(m.totals.powerPerMt)}</td>
                    <td className="num r">{rs2(m.totals.conversionPerMt)}</td>
                    <td className={m.inputs ? undefined : 'v-warn'}>{m.inputs ? 'Saved' : 'Not filled'}</td>
                    <td className={m.powerDays < m.days ? 'v-warn' : undefined}>{m.days === 0 ? '—' : `${m.powerDays} of ${m.days} days`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SourceBox sources={cfg.sources} formula={cfg.formula} />
        </>
      )}
    </DrillDrawer>
  );
}
