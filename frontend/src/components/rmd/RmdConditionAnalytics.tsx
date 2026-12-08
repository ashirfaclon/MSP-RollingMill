'use client';

/**
 * RMD · Condition Analytics — the layout of RMD_Condition_Analytics_Dashboard.png, sources as
 * RMD FACLON Persona - 2. Wired where a source exists; NA everywhere else, never a sample figure:
 *   Actual rate        the ERP's delivery rate (DELIVERY_RATE_MTHRS) — the Visualization TPH (the user,
 *                      25 Nov 2026); opens its drill-down. Online and Offline only — not under Both (the
 *                      user, 8 Dec 2026; as the TPH footer on Visualization, 0473ade);
 *   Specific energy    the VCB 1 / 2 / 3 power forms ÷ ERP Prime + SL;
 *   Mimic              as the sheet (the plant, 21 Oct 2026), no roughing group (the user,
 *                      27 Oct 2026): billet infeed = billets ÷ running hours; route / diverter =
 *                      the CR Mill1/2 stands' running status now; finishing = the finishing drives'
 *                      current and speed while running; finished exit = actual rate. Finishing
 *                      opens each drive.
 *   Costing            the plant's own conversion cost sheet (Conversion_Cost_July26.xlsx; the user,
 *                      7 Dec 2026) — RmdCosting.tsx: Conversion cost, Power cost, Losses cost (₹/MT), the
 *                      sheet as a table, Edit costing. It replaced the CA inputs on RMD (Output opportunity,
 *                      Cost variance, Yield material loss, Output margin, Matched-run, Costing & impact gone).
 *   Online / Offline   (top bar, the user, 13 Nov 2026) production, rate and specific energy of that
 *                      rolling from its ERP entries; costing: the sheet's Online / Offline column.
 */
import { useState } from 'react';
import { useRmdProduction } from './RmdProductionDrawer';
import { lastFigure, useLastEntry } from '@/services/lastEntry';
import RmdMillMimic from './RmdMillMimic';
import { RmdCostingCards, RmdCostingDrawer, RmdCostingPanel, useRmdCosting } from './RmdCosting';
import '@/components/plan/plan.css';
import KpiCard from '@/components/visualization/KpiCard';
import SpecificEnergyCard from '@/components/production/SpecificEnergyCard';
import { fixed } from '@/lib/num';
import { useSelection } from '@/services/hsmProduction';
import { useGlobalSel } from '@/state/globalSel';
import { rangeUrl, useApi, type RmdRunningRateReport } from '@/services/hsmApi';
import RmdRunningRateDrawer from './RmdRunningRateDrawer';
import '@/components/visualization/visualization.css';
import './rmd.css';
import '@/components/asset/asset.css';

export default function RmdConditionAnalytics() {
  const { dates } = useSelection();
  const { rmdMode } = useGlobalSel();
  // No Actual rate under Both (the user, 8 Dec 2026): not even fetched there.
  const showRate = rmdMode !== 'all';
  const rateUrl = showRate ? rangeUrl('/api/rmd/running-rate', dates ? { ...dates, grain: 'day' } : null) : null;
  const rateS = useApi<RmdRunningRateReport>(rateUrl);
  const rate = rateS.data && rateS.dataUrl === rateUrl ? rateS.data.totals : null;
  /* No rate in the period (production not booked yet): the last day the ERP has (the user, 30 Oct 2026). */
  const erpLast = useRmdProduction(dates).data?.erp.lastDate;
  const rateLast = useLastEntry<RmdRunningRateReport>('/api/rmd/running-rate', showRate && !!rate && rate.rateTph == null, erpLast, dates?.from, 'grain=day');
  const [open, setOpen] = useState<'rate' | 'cost' | null>(null);
  const cost = useRmdCosting();


  return (
    <div className="rm-viz">
      <section className={`rm-strip ah-strip ${showRate ? 'ah-strip--five' : 'ah-strip--four'}`} aria-label="Condition KPIs">
        {showRate && <KpiCard
          label="Actual rate"
          value={rate?.rateTph == null ? 'NA' : fixed(rate.rateTph, 2)}
          noEntries={!!rate && rate.rateTph == null}
          lastEntry={lastFigure(rate?.rateTph, rateLast, (d) => d.totals.rateTph, (n) => fixed(n, 2))}
          unit="TPH"
          note=""
          series="prod"
          loading={!rateS.data && !rateS.error}
          onOpen={() => setOpen('rate')}
          openLabel="TPH (delivery rate) per day"
        />}
        <SpecificEnergyCard mill="rmd" />
        <RmdCostingCards c={cost} onOpen={() => setOpen('cost')} />
      </section>

      {/* The plant's costing sheet in place of Matched-run and Costing & impact (the user, 7 Dec 2026). */}
      <div className="rm-row ah-row--one">
        <RmdCostingPanel c={cost} />
      </div>

      <RmdRunningRateDrawer open={showRate && open === 'rate'} onClose={() => setOpen(null)} />
      <RmdCostingDrawer open={open === 'cost'} onClose={() => setOpen(null)} c={cost} />
      {/* The mill mimic — the same twin as Visualization — at the bottom of the page (the user, 30 Oct 2026). */}
      <RmdMillMimic />
    </div>
  );
}
