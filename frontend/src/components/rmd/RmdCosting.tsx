'use client';

/**
 * RMD costing on Condition Analytics — the plant's own conversion cost sheet ("Conversion_Cost_July26.xlsx"; the user,
 * 7 Dec 2026), replacing the CA inputs on RMD. The sheet's three columns are the tabs: Online, Offline, Both (Online +
 * Offline). Cards: Conversion cost (every row added — the sheet's row 23), Power cost, Losses cost, ₹ per MT of finish
 * production; the sheet as a table for the tab; the month-by-month drill-down; Edit costing (CostingInputs).
 * Quantities: the ERP log sheet of the rolling (/api/rmd/costing).
 */
import { useState } from 'react';
import DrillDrawer, { Stats } from '@/components/drill/DrillDrawer';
import SourceBox from '@/components/drill/SourceBox';
import KpiCard from '@/components/visualization/KpiCard';
import Panel from '@/components/Panel';
import CostingInputs, { monthName, type CostingFieldGroup } from '@/components/condition/CostingInputs';
import { fixed } from '@/lib/num';
import { rangeUrl, useApi, type RmdCostColumn, type RmdCostingKey, type RmdCostingReport, type RmdCostLine } from '@/services/hsmApi';
import { useSelection } from '@/services/hsmProduction';
import { useGlobalSel, type RmdModeSel } from '@/state/globalSel';
import '@/components/condition/condition.css';

const TAB: Record<RmdModeSel, string> = { online: 'Online', offline: 'Offline', all: 'Online + Offline' };
const list = (ms: string[]) => (ms.length <= 3 ? ms.map(monthName).join(', ') : `${ms.slice(0, 2).map(monthName).join(', ')} and ${ms.length - 2} more`);
const rs0 = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 0));
const rs2 = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 2));

export function useRmdCosting() {
  const { dates } = useSelection();
  const { rmdMode } = useGlobalSel();
  const url = rangeUrl('/api/rmd/costing', dates);
  const s = useApi<RmdCostingReport>(url);
  const report = s.data && s.dataUrl === url ? s.data : null;
  return { report, col: report ? report.columns[rmdMode] : null, mode: rmdMode, loading: !s.data && !s.error, error: s.error };
}
export type RmdCostingView = ReturnType<typeof useRmdCosting>;

/** Conversion cost, Power cost, Losses cost — ₹ per MT of the tab's production; each opens the month-by-month drill-down. */
export function RmdCostingCards({ c, onOpen }: { c: RmdCostingView; onOpen: () => void }) {
  const t = c.col?.totals;
  const gap = c.report?.missing.length ? `Costing not filled · ${list(c.report.missing)}` : null;
  const open = c.report ? { onOpen, openLabel: 'Costing month by month' } : {};
  const card = (label: string, v: number | null | undefined) => (
    <KpiCard label={label} value={v == null ? 'NA' : fixed(v, 2)} unit="₹/MT" series="prod" loading={c.loading}
      note="" noEntries={v == null ? (gap ?? true) : false} {...open} />
  );
  return (
    <>
      {card('Conversion cost', t?.conversionPerMt)}
      {card('Power cost', t?.powerPerMt)}
      {card('Losses cost', t?.lossPerMt)}
    </>
  );
}

const SRC: Record<RmdCostLine['source'], string> = { erp: 'ERP', typed: 'Typed' };
const WHO: Record<string, string> = { salary: 'Online only', coal: 'Offline only', pci: 'Offline only', reheating: 'Offline only' };

/** The plant's sheet for the tab: every row and the Conversion cost; Edit costing. */
export function RmdCostingPanel({ c }: { c: RmdCostingView }) {
  const [edit, setEdit] = useState(false);
  const r = c.report, col = c.col;
  const rows = (g: RmdCostLine['group']) => (col ? col.lines.filter((l) => l.group === g) : []);
  const months = !r ? '' : r.months.length === 1 ? monthName(r.months[0]!.month) : `${monthName(r.months[0]!.month)} – ${monthName(r.months[r.months.length - 1]!.month)}`;
  return (
    <Panel title="Conversion cost" sub={months ? `${TAB[c.mode]} · ${months} · ₹ per MT of finish production` : undefined} className="rm-panel" bodyClass="rm-body"
      right={<button type="button" className="rm-plan-edit" aria-haspopup="dialog" onClick={() => setEdit(true)} title="The month's rates and costs">Edit costing</button>}>
      {!r || !col ? <p className="v-na">{c.error ?? 'Loading…'}</p> : (
        <>
          {r.missing.length > 0 && <p className="v-warn hc-note">Costing not filled for {list(r.missing)} — Edit costing.</p>}
          <div className="pd-table-wrap">
            <table className="grid pd-table hc-table" aria-label="RMD conversion cost sheet">
              <thead><tr><th>Item</th><th className="r">Rate (₹)</th><th className="r">Quantity</th><th className="r">% · kWh/MT</th><th className="r">Cost (₹)</th><th className="r">₹/MT</th></tr></thead>
              <tbody>
                <tr><td><b>Billet consumption</b> <span className="hc-src">ERP</span></td><td /><td className="num r">{col.billetMt == null ? '—' : `${fixed(col.billetMt, 2)} MT`}</td><td /><td /><td /></tr>
                <tr><td><b>Finish production</b> <span className="hc-src">ERP · Prime + SL</span></td><td /><td className="num r">{col.productionMt == null ? '—' : `${fixed(col.productionMt, 2)} MT`}</td><td /><td /><td /></tr>
                <tr className="hc-sec"><td colSpan={6}>Losses · ₹ per MT</td></tr>
                {rows('loss').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">{SRC[l.source]}</span></td>
                    <td className="num r">{rs0(l.rate)}</td>
                    <td className="num r">{l.qty == null ? '—' : `${fixed(l.qty, 2)} MT`}</td>
                    <td className="num r">{l.pct == null ? '—' : `${fixed(l.pct, 2)} %`}</td>
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-sec"><td colSpan={6}>Power · ₹ per kWh</td></tr>
                {rows('power').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">Typed kWh/MT</span></td>
                    <td className="num r">{rs2(l.rate)}</td>
                    <td className="num r">{l.qty == null ? '—' : `${fixed(l.qty, 0)} kWh`}</td>
                    <td className="num r">{l.kwhPerMt == null ? '—' : fixed(l.kwhPerMt, 2)}</td>
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-sec"><td colSpan={6}>Other costs</td></tr>
                {rows('other').map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b> <span className="hc-src">{l.key === 'salesCommission' ? 'Typed ₹/MT' : WHO[l.key] ? `Typed · ${WHO[l.key]}` : 'Typed · by production'}</span></td>
                    <td className="num r">{rs0(l.rate)}</td><td /><td />
                    <td className="num r">{rs0(l.rs)}</td>
                    <td className="num r">{rs2(l.rsPerMt)}</td>
                  </tr>
                ))}
                <tr className="hc-total"><td>Losses</td><td /><td /><td /><td className="num r">{rs0(col.totals.lossRs)}</td><td className="num r">{rs2(col.totals.lossPerMt)}</td></tr>
                <tr className="hc-total"><td>Power</td><td /><td /><td /><td className="num r">{rs0(col.totals.powerRs)}</td><td className="num r">{rs2(col.totals.powerPerMt)}</td></tr>
                <tr className="hc-total"><td>Other costs</td><td /><td /><td /><td className="num r">{rs0(col.totals.otherRs)}</td><td className="num r">{rs2(col.totals.otherPerMt)}</td></tr>
                <tr className="hc-total hc-key"><td>Conversion cost</td><td /><td /><td /><td className="num r">{rs0(col.totals.conversionRs)}</td><td className="num r">{rs2(col.totals.conversionPerMt)}</td></tr>
              </tbody>
            </table>
          </div>
        </>
      )}
      <CostingInputs mill="rmd" open={edit} onClose={() => setEdit(false)} fields={FIELDS}
        note="Miss roll, end cut, chip off, burning loss, short length, billet consumption and finish production come from the ERP, per rolling. Monthly ₹ are split between Online and Offline by production; salary goes to Online, coal, PCI and re-heating to Offline." />
    </Panel>
  );
}

const FORMULA = [
  'Each row ₹ ÷ finish production (Prime + SL) of the tab = its ₹/MT; Conversion cost = every row added (the sheet\'s row 23)',
  'Miss roll, end cut, chip off = ERP MT × scrap rate; burning loss and short length × their own rates — per rolling; % = MT ÷ billet consumption × 100',
  'Power = typed kWh/MT of the rolling × production × ₹/kWh (the meters can\'t split Online and Offline)',
  'Roll, store, branding, contractor, loading contractor: the month\'s ₹ split between Online and Offline by production; salary Online only; coal, PCI, re-heating furnace Offline only (as the sheet)',
  'Sales commission / Bandhan: ₹/MT on all production (the sheet left it off Online — corrected, the user)',
  'Online + Offline: ₹ and MT added, ÷ all production. Part of a month: the days\' ERP MT, the month\'s rates, typed ₹ by the share of the month\'s days; several months added up',
];

export function RmdCostingDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: RmdCostingView }) {
  const r = c.report, t = c.col?.totals;
  const of = (col: RmdCostColumn) => col.totals;
  return (
    <DrillDrawer open={open} onClose={onClose} title="Conversion cost" sub={`RMD · ${TAB[c.mode]} · ₹ per MT of finish production · month by month`}
      loading={c.loading} error={c.error} hasData={!!r}>
      {r && t && (
        <>
          <Stats items={[
            { label: 'Conversion cost', value: t.conversionPerMt == null ? 'NA' : fixed(t.conversionPerMt, 2), unit: '₹/MT', tone: t.conversionPerMt == null ? 'v-na' : undefined },
            { label: 'Power cost', value: t.powerPerMt == null ? 'NA' : fixed(t.powerPerMt, 2), unit: '₹/MT', tone: t.powerPerMt == null ? 'v-na' : undefined },
            { label: 'Losses cost', value: t.lossPerMt == null ? 'NA' : fixed(t.lossPerMt, 2), unit: '₹/MT', tone: t.lossPerMt == null ? 'v-na' : undefined },
            { label: 'Finish production', value: c.col?.productionMt == null ? 'NA' : fixed(c.col.productionMt, 2), unit: 'MT · ERP' },
          ]} />
          <div className="pd-table-wrap">
            <table className="grid pd-table" aria-label="Costing month by month">
              <thead><tr><th>Month</th><th>Days</th><th className="r">Production (MT)</th><th className="r">Losses (₹/MT)</th><th className="r">Power (₹/MT)</th><th className="r">Other (₹/MT)</th><th className="r">Conversion (₹/MT)</th><th>Costing</th></tr></thead>
              <tbody>
                {r.months.map((m) => {
                  const col = m.columns[c.mode];
                  return (
                    <tr key={m.month}>
                      <td><b>{monthName(m.month)}</b></td>
                      <td>{m.from.slice(8)}–{m.to.slice(8)}</td>
                      <td className="num r">{rs2(col.productionMt)}</td>
                      <td className="num r">{rs2(of(col).lossPerMt)}</td>
                      <td className="num r">{rs2(of(col).powerPerMt)}</td>
                      <td className="num r">{rs2(of(col).otherPerMt)}</td>
                      <td className="num r">{rs2(of(col).conversionPerMt)}</td>
                      <td className={m.inputs ? undefined : 'v-warn'}>{m.inputs ? 'Saved' : 'Not filled'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <SourceBox
            sources={[
              { name: 'ERP', rows: [
                ['Table', 'ATTR_TRAN_DATA_HEAD / BODY, Production Log Sheet FA-SKJ; Online RO001, Offline RO002'],
                ['Field', 'INPUT_MT (billet consumption), PRODUCT_PRIME_SLENGTH_MT (finish production), MISROLL_MT, ENDCUT_MT, CHIP_OFF_MT, BLOSS_MT, FINISH_PRODUCT_SLENGTH_MT'],
              ] },
              { name: 'Dashboard', rows: [['Edit costing', 'the month\'s rates per rolling, ₹/kWh and kWh/MT per rolling, roll, store, branding, salary, contractor, loading contractor, coal, PCI, re-heating furnace, sales commission — saved to the logbook (ca-inputs/rmd-costing)']] },
            ]}
            formula={FORMULA}
          />
        </>
      )}
    </DrillDrawer>
  );
}

const FIELDS: CostingFieldGroup<RmdCostingKey>[] = [
  { group: 'Online · rates, ₹ per MT', items: [
    { key: 'scrapRateOnline', label: 'Scrap — miss roll, end cut, chip off' }, { key: 'burningLossRateOnline', label: 'Burning loss' },
    { key: 'shortLengthRateOnline', label: 'Short length' },
  ] },
  { group: 'Offline · rates, ₹ per MT', items: [
    { key: 'scrapRateOffline', label: 'Scrap — miss roll, end cut, chip off' }, { key: 'burningLossRateOffline', label: 'Burning loss' },
    { key: 'shortLengthRateOffline', label: 'Short length' },
  ] },
  { group: 'Power', items: [
    { key: 'powerRate', label: 'Power rate (₹ per kWh)' }, { key: 'kwhPerMtOnline', label: 'Online (kWh per MT)' },
    { key: 'kwhPerMtOffline', label: 'Offline (kWh per MT)' },
  ] },
  { group: 'Costs for the month · ₹ (split by production)', items: [
    { key: 'rollRs', label: 'Roll consumption' }, { key: 'storeRs', label: 'Store consumption' }, { key: 'brandingRs', label: 'Branding' },
    { key: 'contractorRs', label: 'Contractor cost' }, { key: 'loadingContractorRs', label: 'Loading contractor cost' },
  ] },
  { group: 'Costs for the month · ₹ (one rolling)', items: [
    { key: 'salaryRs', label: 'Salary — Online' }, { key: 'coalRs', label: 'Coal consumption — Offline' },
    { key: 'pciRs', label: 'PCI cost — Offline' }, { key: 'reheatingRs', label: 'Re-heating furnace — Offline' },
  ] },
  { group: 'Sales', items: [{ key: 'salesCommissionPerMt', label: 'Sales commission / Bandhan (₹ per MT)' }] },
];
