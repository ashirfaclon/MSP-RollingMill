'use client';

/**
 * LSM / RMS · Condition Analytics (the user, 12 Dec 2026: the conversion cost panel "like rmd and hsm", LSM then RMS):
 *   Actual rate      ERP production ÷ running hours from the mill's Production Sheet — the Visualization running rate;
 *   Specific energy  the mill's power form ÷ ERP production — the Visualization card;
 *   Costing          the mill's own costing sheet (SheetCosting.tsx, with LsmCosting / RmsCosting): Conversion cost,
 *                    Power cost, Losses cost (₹/MT), the sheet as a table, Edit costing.
 * It replaced the CA inputs on both (Output opportunity, Cost variance, Yield material loss, Output margin, Matched-run
 * and Costing & impact are gone from every mill). No mill mimic on LSM or RMS (the user, 23 and 26 Oct 2026).
 */
import { useState } from 'react';
import { lastFigure, useLastEntry } from '@/services/lastEntry';
import KpiCard from '@/components/visualization/KpiCard';
import SpecificEnergyCard from '@/components/production/SpecificEnergyCard';
import { FormRunningRateDrawer } from '@/components/production/FormRunningRate';
import { fixed } from '@/lib/num';
import { useSelection } from '@/services/hsmProduction';
import { rangeUrl, useApi, type FormRunningRateReport } from '@/services/hsmApi';
import { SheetCostingCards, SheetCostingDrawer, SheetCostingPanel, useSheetCosting, type SheetMill } from './SheetCosting';
import { LSM_COSTING } from './LsmCosting';
import { RMS_COSTING } from './RmsCosting';
import { useLastRateDate } from './useLastRateDate';
import '@/components/plan/plan.css';
import '@/components/visualization/visualization.css';
import '@/components/asset/asset.css';
import './condition.css';

const CONFIG = { lsm: LSM_COSTING, rms: RMS_COSTING } as const;

export default function SheetMillConditionAnalytics({ mill }: { mill: SheetMill }) {
  const { dates } = useSelection();
  const url = rangeUrl(`/api/${mill}/running-rate`, dates ? { ...dates, grain: 'day' } : null);
  const rateS = useApi<FormRunningRateReport>(url);
  const rate = rateS.data && rateS.dataUrl === url ? rateS.data.totals.rateTph : null;
  /* No rate in the period: the last day with both production and running hours (the user, 30 Oct 2026). */
  const needRate = !!rateS.data && rateS.dataUrl === url && rate === null;
  const rateLast = useLastEntry<FormRunningRateReport>(`/api/${mill}/running-rate`, needRate, useLastRateDate(mill, needRate, dates?.from), dates?.from, 'grain=day');
  const [open, setOpen] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const cost = useSheetCosting(mill);
  const cfg = CONFIG[mill];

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
        <SpecificEnergyCard mill={mill} />
        <SheetCostingCards c={cost} onOpen={() => setCostOpen(true)} />
      </section>

      {/* The plant's costing sheet in place of Matched-run and Costing & impact (the user, 12 Dec 2026). */}
      <div className="rm-row ah-row--one">
        <SheetCostingPanel c={cost} cfg={cfg} />
      </div>

      <FormRunningRateDrawer mill={mill} open={open} onClose={() => setOpen(false)} />
      <SheetCostingDrawer open={costOpen} onClose={() => setCostOpen(false)} c={cost} cfg={cfg} />
    </div>
  );
}
