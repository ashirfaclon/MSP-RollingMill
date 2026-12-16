'use client';

/**
 * RMD costing on Condition Analytics — the plant's own conversion cost sheet (the user, 7 Dec 2026; with the plant's
 * notes on each row, 9 Dec 2026), replacing the CA inputs on RMD. The sheet's three columns are the tabs: Online, Offline, Both (Online +
 * Offline). Cards: Conversion cost (every row added — the sheet's row 23), Power cost, Losses cost, ₹ per MT of finish
 * production; the sheet as a table for the tab; the month-by-month drill-down; Edit costing (CostingInputs).
 * Quantities: the ERP log sheet of the rolling and the dashboard's power and coal from it (/api/rmd/costing); every rate
 * one figure for both rollings.
 */
import { useState } from 'react';
import SkeletonTable from '@/components/visualization/SkeletonTable';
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

const mt = (v: number | null | undefined) => (v == null ? '—' : fixed(v, 2));
/** The sheet's own row names. Coal is just "Coal Consumption" — no "@… kg" (the plant, 16 Dec 2026). */
const SHEET_NAME: Record<string, string> = {
  missRoll: 'Miss roll', endCut: 'Endcut', chipOff: 'Chip off', burningLoss: 'Burning Loss', shortLength: 'Short Length',
  power: 'Power Consumption (Kwh/Mt)', roll: 'Roll Consumption', store: 'Store Consumption', branding: 'Branding', salary: 'Salary',
  contractor: 'Contractor Cost', loading: 'Loading Contractor Cost', pci: 'PCI Cost', reheating: 'Re-Heating Furnace',
  salesCommission: 'Sales Commission/Bandhan',
};
const OFFLINE_ONLY = new Set(['coal', 'pci', 'reheating']);
const nameOf = (l: RmdCostLine) => (l.key === 'coal' ? 'Coal Consumption' : SHEET_NAME[l.key] ?? l.label);
/**
 * Sales commission's Mt cell: the ₹/MT typed in Edit costing — on Online + Offline both rates, since its Cost/Mt there is
 * the commission spread over both productions (Online 0, Offline 500 → about 232), not a rate anyone typed (the plant,
 * 16 Dec 2026: "I enter 500, it changes to 100").
 */
const typedRate = (v: number | null | undefined) => (v == null ? '—' : `₹${fixed(v, 0)}/MT`);
function commissionRates(r: RmdCostingReport, mode: RmdModeSel): string {
  const rate = (m: 'online' | 'offline') => r.columns[m].lines.find((l) => l.key === 'salesCommission')?.rate;
  if (mode !== 'all') return typedRate(rate(mode));
  return rate('online') == null && rate('offline') == null ? '—' : `Online ${typedRate(rate('online'))} · Offline ${typedRate(rate('offline'))}`;
}

/** The plant's sheet for the tab: every row and the Conversion cost; Edit costing. */
export function RmdCostingPanel({ c }: { c: RmdCostingView }) {
  const [edit, setEdit] = useState(false);
  const r = c.report, col = c.col;
  const months = !r ? '' : r.months.length === 1 ? monthName(r.months[0]!.month) : `${monthName(r.months[0]!.month)} – ${monthName(r.months[r.months.length - 1]!.month)}`;
  return (
    <Panel title="Conversion cost" sub={months ? `${TAB[c.mode]} · ${months} · ₹ per MT of finish production` : undefined} className="rm-panel" bodyClass="rm-body"
      right={<button type="button" className="rm-plan-edit" aria-haspopup="dialog" onClick={() => setEdit(true)} title="The month's rates and costs">Edit costing</button>}>
      {!r || !col ? (c.error ? <p className="v-na">{c.error}</p> : <SkeletonTable rows={14} cols={4} label="Loading the conversion cost" />) : (
        <>
          {r.missing.length > 0 && <p className="v-warn hc-note">Costing not filled for {list(r.missing)} — Edit costing.</p>}
          {/* As the plant's sheet, and nothing it doesn't have (the user, 9 Dec 2026): Particular · Mt · % · Cost/Mt. As the
              sheet, power's kWh/MT and the month's ₹ sit in the Mt column; sales commission's there is its typed rate. */}
          <div className="pd-table-wrap">
            <table className="grid pd-table hc-table" aria-label="RMD conversion cost sheet">
              <thead><tr><th>Particular</th><th className="r">Mt</th><th className="r">%</th><th className="r">Cost/Mt</th></tr></thead>
              <tbody>
                <tr><td><b>Billet Consumption (Mt)</b></td><td className="num r">{mt(col.billetMt)}</td><td /><td /></tr>
                <tr><td><b>Finish Production (Mt)</b></td><td className="num r">{mt(col.productionMt)}</td><td /><td /></tr>
                {col.lines.map((l) => {
                  // A row of the other rolling only is blank on this tab, as the sheet leaves it.
                  const off = (c.mode === 'online' && OFFLINE_ONLY.has(l.key)) || (c.mode === 'offline' && l.key === 'salary');
                  return (
                    <tr key={l.key}>
                      <td><b>{nameOf(l)}</b></td>
                      <td className="num r">{off ? '' : l.key === 'salesCommission' ? commissionRates(r, c.mode) : l.group === 'loss' ? mt(l.qty) : l.group === 'power' ? rs2(l.kwhPerMt) : rs0(l.rs)}</td>
                      <td className="num r">{l.group === 'loss' ? (l.pct == null ? '—' : `${fixed(l.pct, 2)} %`) : ''}</td>
                      <td className="num r">{off ? '' : rs2(l.rsPerMt)}</td>
                    </tr>
                  );
                })}
                <tr className="hc-total hc-key"><td>Conversion Cost (Total)</td><td /><td /><td className="num r">{rs2(col.totals.conversionPerMt)}</td></tr>
              </tbody>
            </table>
          </div>
        </>
      )}
      <CostingInputs mill="rmd" open={edit} onClose={() => setEdit(false)} fields={FIELDS}
        note="One rate for both rollings, except sales commission (Online and Offline). The losses, billet consumption, finish production, power kWh/MT and coal MT come from the ERP, per rolling. Monthly ₹ are split between Online and Offline by production; salary goes to Online, PCI and re-heating to Offline; sales commission is on each rolling's production at its own rate." />
    </Panel>
  );
}

const FORMULA = [
  'Billet consumption = finish production (Prime + SL) + miss roll + end cut + chip off + burning loss',
  'Miss roll, end cut, chip off, burning loss, short length: % = MT ÷ billet consumption × 100; ₹/MT = MT × the row\'s rate ÷ billet consumption',
  'Power ₹/MT = kWh/MT (the dashboard\'s: ERP TOTAL_POWER_CONSUMPTION ÷ Prime + SL of the rolling) × ₹/kWh',
  'Coal ₹/MT = coal MT (ERP, Offline) × ₹ per MT of coal ÷ finish production — Offline only',
  'Roll, store, branding, contractor, loading contractor: the month\'s ₹ split between Online and Offline by production, ÷ finish production; salary Online only; PCI, re-heating furnace Offline only',
  'Sales commission / Bandhan: ₹/MT of each rolling\'s production — one rate for Online, one for Offline; the Mt column shows the rate typed (Online + Offline: both). Cost/Mt on Online + Offline = Online ₹ + Offline ₹ ÷ both productions',
  'Conversion cost = every row\'s ₹/MT added (the sheet\'s row 23). Online + Offline: ₹ and MT added. Part of a month: the days\' ERP MT, the month\'s rates, typed ₹ by the share of the month\'s days',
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
                ['Field', 'PRODUCT_PRIME_SLENGTH_MT (finish production), MISROLL_MT, ENDCUT_MT, CHIP_OFF_MT, BLOSS_MT, FINISH_PRODUCT_SLENGTH_MT, TOTAL_POWER_CONSUMPTION, TOTAL_COAL_CONSUMPTION'],
              ] },
              { name: 'Dashboard', rows: [['Edit costing', 'the month\'s loss rates, ₹/kWh, ₹ per MT of coal, roll, store, branding, salary, contractor, loading contractor, PCI, re-heating furnace, sales commission — saved to the logbook (ca-inputs/rmd-costing)']] },
            ]}
            formula={FORMULA}
          />
        </>
      )}
    </DrillDrawer>
  );
}

const FIELDS: CostingFieldGroup<RmdCostingKey>[] = [
  { group: 'Loss rates · ₹ per MT', items: [
    { key: 'missRollRate', label: 'Miss roll' }, { key: 'endCutRate', label: 'End cut' }, { key: 'chipOffRate', label: 'Chip off' },
    { key: 'burningLossRate', label: 'Burning loss' }, { key: 'shortLengthRate', label: 'Short length' },
  ] },
  { group: 'Power and coal', items: [
    { key: 'powerRate', label: 'Power rate (₹ per kWh)' }, { key: 'coalRate', label: 'Coal rate (₹ per MT of coal)' },
  ] },
  { group: 'Costs for the month · ₹ (split by production)', items: [
    { key: 'rollRs', label: 'Roll consumption' }, { key: 'storeRs', label: 'Store consumption' }, { key: 'brandingRs', label: 'Branding' },
    { key: 'contractorRs', label: 'Contractor cost' }, { key: 'loadingContractorRs', label: 'Loading contractor cost' },
  ] },
  { group: 'Costs for the month · ₹ (one rolling)', items: [
    { key: 'salaryRs', label: 'Salary — Online' }, { key: 'pciRs', label: 'PCI cost — Offline' }, { key: 'reheatingRs', label: 'Re-heating furnace — Offline' },
  ] },
  { group: 'Sales commission / Bandhan · ₹ per MT', items: [
    { key: 'salesCommissionOnlinePerMt', label: 'Online' }, { key: 'salesCommissionOfflinePerMt', label: 'Offline' },
  ] },
];
