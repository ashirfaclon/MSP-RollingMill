'use client';

/**
 * LSM · Condition Analytics (the user, 12 Dec 2026: "build the lsm conversion cost panel like rmd and hsm"):
 *   Actual rate      ERP production ÷ running hours from the LSM Production Sheet — the Visualization running rate;
 *   Specific energy  the Daily Power Consumption Record ÷ ERP production — the Visualization card;
 *   Costing          the plant's own conversion cost sheet (EBIDITA & CONVERSION COST NOV LSM.xls) — LsmCosting.tsx:
 *                    Conversion cost, Power cost, Losses cost (₹/MT), the sheet as a table, Edit costing.
 * It replaced the CA inputs on LSM (Output opportunity, Cost variance, Yield material loss, Output margin, Matched-run
 * and Costing & impact are gone from LSM, as from HSM and RMD; RMS keeps them — FormMillConditionAnalytics).
 * No mill mimic on LSM (the user, 23 Oct 2026).
 */
import { useState } from 'react';
import { lastFigure, useLastEntry } from '@/services/lastEntry';
import { useLastRateDate } from '@/components/condition/CaCosting';
import KpiCard from '@/components/visualization/KpiCard';
import SpecificEnergyCard from '@/components/production/SpecificEnergyCard';
import { FormRunningRateDrawer } from '@/components/production/FormRunningRate';
import { fixed } from '@/lib/num';
import { useSelection } from '@/services/hsmProduction';
import { rangeUrl, useApi, type FormRunningRateReport } from '@/services/hsmApi';
import { LsmCostingCards, LsmCostingDrawer, LsmCostingPanel, useLsmCosting } from './LsmCosting';
import '@/components/plan/plan.css';
import '@/components/visualization/visualization.css';
import '@/components/asset/asset.css';
import './condition.css';

export default function LsmConditionAnalytics() {
  const { dates } = useSelection();
  const url = rangeUrl('/api/lsm/running-rate', dates ? { ...dates, grain: 'day' } : null);
  const rateS = useApi<FormRunningRateReport>(url);
  const rate = rateS.data && rateS.dataUrl === url ? rateS.data.totals.rateTph : null;
  /* No rate in the period: the last day with both production and running hours (the user, 30 Oct 2026). */
  const needRate = !!rateS.data && rateS.dataUrl === url && rate === null;
  const rateLast = useLastEntry<FormRunningRateReport>('/api/lsm/running-rate', needRate, useLastRateDate('lsm', needRate, dates?.from), dates?.from, 'grain=day');
  const [open, setOpen] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const cost = useLsmCosting();

  return (
    <div className="rm-viz ah">
      <section className="rm-strip ah-strip ah-strip--five" aria-label="Condition KPIs">
        <KpiCard
          label="Actual rate"
          value={rate === null ? 'NA' : fixed(rate, 2)}
          noEntries={needRate}
          lastEntry={lastFigure(rate, rateLast, (d) => d.totals.rateTph, (n) => fixed(n, 2))}
          unit="TPH"
          note=""
          series="prod"
          loading={!rateS.data && !rateS.error}
          onOpen={() => setOpen(true)}
          openLabel="Running rate per day"
        />
        <SpecificEnergyCard mill="lsm" />
        <LsmCostingCards c={cost} onOpen={() => setCostOpen(true)} />
      </section>

      {/* The plant's costing sheet in place of Matched-run and Costing & impact (the user, 12 Dec 2026). */}
      <div className="rm-row ah-row--one">
        <LsmCostingPanel c={cost} />
      </div>

      <FormRunningRateDrawer mill="lsm" open={open} onClose={() => setOpen(false)} />
      <LsmCostingDrawer open={costOpen} onClose={() => setCostOpen(false)} c={cost} />
    </div>
  );
}
