'use client';

/**
 * RMD · Visualization — laid out like the HSM screen: KPI strip, mill mimic, then two rows of
 * paired panels. Only what the plant has confirmed is wired; everything else is NA, never a
 * sample figure:
 *   Production by shift   targets from the plant's month-wise FY plan (Prime + SL), half per
 *                         shift; output per shift NA (not in the ERP); whole day = ERP Prime + SL
 *                         vs plan. TPH = the ERP's delivery rate (DELIVERY_RATE_MTHRS — the user, 25 Nov 2026;
 *                         was billet input ÷ adjusted running hours).
 *   Finished stock card   the total of Finished stock by size (ERP item ledger, FGYRDP, at the period
 *                         end), dated; no Order allocation panel (the user, 31 Oct 2026).
 *   Material balance      billet input, finished and the four losses from the ERP log sheet
 *                         (FA-SKJ); billets from Influx.
 *   Finished stock by size  ERP item ledger, FGYRDP, to the period end; a size opens its SKUs.
 *
 */
import Panel from '@/components/Panel';
import BalanceStats from '@/components/production/BalanceStats';
import { ofInput } from '@/components/production/ofInput';
import type { Series } from '@/components/visualization/KpiCard';
import { fixed } from '@/lib/num';
import { useState, type KeyboardEvent } from 'react';
import { useSelection } from '@/services/hsmProduction';
import { rangeUrl, useApi, type RmdBilletsReport, type RmdRunningRateReport } from '@/services/hsmApi';
import RmdKpiStrip from './RmdKpiStrip';
import RmdProductionDrawer, { BALANCE, balancePct, useRmdProduction, type BalanceKey } from './RmdProductionDrawer';
import { useGlobalSel } from '@/state/globalSel';
import RmdMillMimic from './RmdMillMimic';
import RmdBilletsDrawer from './RmdBilletsDrawer';
import RmdShiftProduction from './RmdShiftProduction';
import RmdRunningRateDrawer from './RmdRunningRateDrawer';
import RmdStockBySize from './RmdStockBySize';
import '@/components/visualization/visualization.css';
import './rmd.css';

export default function RmdVisualization() {
  const rolling = useGlobalSel().rmdMode;
  return (
    <div className="rm-viz">
      <RmdKpiStrip />
      <div className="rm-row">
        {/* TPH · delivery rate: Online and Offline only, not under Both (the user, 27 Nov 2026). */}
        <RmdShiftProduction rate={rolling === 'all' ? null : <RunningRateFoot />} />
        <RmdStockBySize />
      </div>
      <div className="rm-row rm-row--full">
        <MaterialBalance />
      </div>
      {/* The mill mimic sits at the bottom of every page that has one (the user, 30 Oct 2026). */}
      <RmdMillMimic />
    </div>
  );
}

/* ----------------------------- Running rate ------------------------------ */

/** ERP billet input ÷ adjusted running hours over the Duration period. */
function RunningRateFoot() {
  const { dates } = useSelection();
  const url = rangeUrl('/api/rmd/running-rate', dates ? { ...dates, grain: 'day' } : null);
  const { data, dataUrl, error } = useApi<RmdRunningRateReport>(url);
  const current = data && dataUrl === url ? data : null;
  const rate = current?.totals.rateTph ?? null;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="rm-foot-item rm-foot-btn" onClick={() => setOpen(true)} aria-haspopup="dialog" title="TPH (delivery rate) per day, from the ERP log sheet">
        <span className="rm-k">TPH · delivery rate</span>
        {!current && !error
          ? <span className="skel skel--num" role="status" aria-label="Loading" />
          : <span className={`rm-foot-v num ${rate === null ? 'v-na' : 'v-val'}`}>{rate === null ? 'NA' : `${fixed(rate, 2)} TPH`}</span>}
      </button>
      <RmdRunningRateDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/* ----------------------- Material & operating balance --------------------- */

/** The four losses the RMD log sheet books (codes as the plant gave them). */
const LOSSES: { key: 'burningLossMt' | 'endCutMt' | 'missRollMt' | 'chipOffMt'; label: string; series: Series }[] = [
  { key: 'burningLossMt', label: 'Burning loss', series: 'bloss' },
  { key: 'endCutMt', label: 'End cut', series: 'endcut' },
  { key: 'missRollMt', label: 'Miss-roll', series: 'missroll' },
  { key: 'chipOffMt', label: 'Chip off', series: 'reject' },
];
const mt = (v: number | null | undefined) => (v === null || v === undefined ? 'NA' : `${fixed(v, 1)} MT`);

/**
 * Drawn like the HSM panel: billet input split into finished | mass difference, to scale,
 * then the losses opened out, then the billet count. Billet input (INPUT_MT), finished
 * (Prime + SL) and the losses come from the ERP log sheet; mass difference and yield are
 * computed in the backend. The whole balance is one click: the drawer shows it per day. The strip under it
 * (the user, 25 Nov 2026, the plant's sheet): Billets in, CCM bypass (Online and Both only), RMD bypass and Short
 * length, each opening its own per-day drill-down. RMD bypass and Short length show their % of billet input beside the
 * MT (the user, 8 Dec 2026; balancePct).
 */
function MaterialBalance() {
  const { dates } = useSelection();
  const url = rangeUrl('/api/rmd/billets', dates ? { ...dates, grain: 'day' } : null);
  const { data, dataUrl, error } = useApi<RmdBilletsReport>(url);
  const billets = data && dataUrl === url ? data.totals.totalPcs : null;
  const loading = !(data && dataUrl === url) && !error;
  // Billets in is the one figure here read from Influx (the plant counters), not the ERP (the user, 26 Nov 2026):
  // it opens the Influx drill-down, and says so on the tile when Influx is not answering.
  const influxDown = !!data && dataUrl === url && data.influx.connection === 'down';
  const [billetsOpen, setBilletsOpen] = useState(false);
  const prod = useRmdProduction(dates);
  const t = prod.data?.totals ?? null;
  const [open, setOpen] = useState(false);
  const [metric, setMetric] = useState<BalanceKey | null>(null);
  const offline = useGlobalSel().rmdMode === 'offline';
  const keys: BalanceKey[] = offline ? ['millBypassMt', 'shortLengthMt'] : ['ccmBypassMt', 'millBypassMt', 'shortLengthMt'];
  const openOnKey = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); } };

  // A loss that is 0 for the period isn't there: no segment, no legend entry. No data stays NA.
  const losses = LOSSES.map((l) => ({ ...l, value: t?.[l.key] ?? null })).filter((l) => l.value === null || l.value >= 0.05);
  const lossSum = losses.reduce((a, l) => a + (l.value ?? 0), 0);
  const finishedPct = t?.productionMt != null && t.billetInputMt ? (t.productionMt / t.billetInputMt) * 100 : 0;

  return (
    <Panel title="Material & operating balance" className="rm-panel" bodyClass="rm-body">
      <div
        className="rm-mb rm-mb--button"
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label="Material balance, per day"
        title="Finished and losses, per day"
        onClick={() => setOpen(true)}
        onKeyDown={openOnKey}
      >
        <div className="rm-mb-head">
          <Figure label="Billet input" value={mt(t?.billetInputMt)} />
          <Figure label="Yield" value={t?.massYieldPct == null ? 'NA' : `${fixed(t.massYieldPct, 1)}%`} tone="order" end />
        </div>
        <span className="rm-mb-bar rm-mb-bar--input" role="img" aria-label={t?.billetInputMt == null ? 'Billet input: not available yet' : `Finished ${fixed(finishedPct, 1)}% of billet input`}>
          {t?.billetInputMt != null && <i className="rm-mb-seg rm-tone--order" style={{ width: `${finishedPct}%` }} />}
        </span>
        <div className="rm-mb-labels">
          <span className="rm-mb-caption rm-tone--order">Finished <b className={`num ${t?.productionMt == null ? 'v-na' : ''}`}>{mt(t?.productionMt)}</b></span>
          <span className="rm-mb-caption rm-tone--diff">Mass difference <b className={`num ${t?.massDiffMt == null ? 'v-na' : ''}`}>{mt(t?.massDiffMt)}</b>
            {/* As HSM: each figure with its share of the billet input (the user, 30 Oct 2026). */}
            {ofInput(t?.massDiffMt, t?.billetInputMt) && <>{' '}<span className="rm-mb-dim num">· {ofInput(t?.massDiffMt, t?.billetInputMt)} of input</span></>}</span>
        </div>

        {/* The losses the log sheet books, opened out to full width, to scale with each other. */}
        <div className="rm-mb-losses">
          <span className="rm-mb-bar rm-mb-bar--loss" role="img" aria-label={`Losses ${mt(t?.lossesMt)}: ${losses.map((l) => `${l.label.toLowerCase()} ${mt(l.value)}`).join(', ')}`}>
            {lossSum > 0 && losses.map((l) => (
              <i key={l.key} className={`rm-mb-seg rm-tone--${l.series}`} style={{ width: `${((l.value ?? 0) / lossSum) * 100}%` }} title={`${l.label} ${mt(l.value)}`} />
            ))}
          </span>
          <div className="rm-mb-legend">
            {losses.map((l) => (
              <span key={l.key} className={`rm-mb-link rm-tone--${l.series}`}>
                <i className="rm-dot" aria-hidden />
                <span>{l.label} <b className={`num ${l.value === null ? 'v-na' : ''}`}>{mt(l.value)}</b>{ofInput(l.value, t?.billetInputMt) && <>{' '}<span className="rm-mb-dim num">{ofInput(l.value, t?.billetInputMt)}</span></>}</span>
              </span>
            ))}
          </div>
        </div>

      </div>
      <BalanceStats items={[
        { key: 'in', label: 'Billets in', value: billets, unit: 'pcs', whole: true, loading, onOpen: () => setBilletsOpen(true),
          title: 'Billets in per day, from the Influx plant counters (not the ERP)', note: influxDown ? 'Influx not answering' : undefined },
        ...keys.map((k) => ({
          key: k, label: BALANCE[k].name, value: t?.[k] ?? null, unit: 'MT', pct: t ? balancePct(t, k) : null, loading: !prod.data && !prod.error,
          onOpen: () => setMetric(k), title: `${BALANCE[k].name} per day, from the ERP log sheet`,
        })),
      ]} />
      <RmdProductionDrawer view="balance" open={open} onClose={() => setOpen(false)} />
      <RmdBilletsDrawer open={billetsOpen} onClose={() => setBilletsOpen(false)} />
      <RmdProductionDrawer view={metric ?? 'balance'} open={metric !== null} onClose={() => setMetric(null)} />
    </Panel>
  );
}

/** A plain headline figure (no drill-down yet). */
function Figure(props: { label: string; value: string; tone?: Series; end?: boolean }) {
  return (
    <span className={`rmd-figure${props.tone ? ` rm-tone--${props.tone}` : ''}${props.end ? ' rmd-figure--end' : ''}`}>
      <span className="rm-k">{props.label}</span>
      <span className={`rm-mb-figure-v num ${props.value === 'NA' ? 'v-na' : ''}`}>{props.value}</span>
    </span>
  );
}
