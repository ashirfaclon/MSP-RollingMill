'use client';

/**
 * HSM Breakdown drill-down with the department split (the user, 9 Dec 2026). The ERP log sheet gives one delay figure
 * a day (DELAY_HRS — the card); the plant's daily checklist "HSM Delay Hours (Department wise)" splits it into
 * Electrical, Mechanical, Operation and Others (added 9 Dec 2026). Per period: the ERP total, each department (Σ of its days in the checklist),
 * and "Not split yet" = ERP − the three — days the checklist missed or that don't add up. The checklist has no
 * Online / Offline: the split is shown under Online and Both (the ERP books HSM delays on Online entries).
 */
import { useMemo } from 'react';
import { Stats } from './DrillDrawer';
import DrillChart, { fmtNum, type DrillSeries } from './DrillChart';
import SourceBox from './SourceBox';
import { dm } from '@/services/hsmProduction';
import type { HsmDelayDay, HsmDelaysReport, LogPeriod, LogSheetReport } from '@/services/hsmApi';

const DEPTS = [
  { key: 'electricalHrs', name: 'Electrical', token: '--s-pred' },
  { key: 'mechanicalHrs', name: 'Mechanical', token: '--violet' },
  { key: 'operationHrs', name: 'Operation', token: '--s-order' },
  { key: 'otherHrs', name: 'Others', token: '--s-alt' },
] as const;
type DeptKey = (typeof DEPTS)[number]['key'];

export interface SplitPeriod {
  x: LogPeriod;
  dept: Record<DeptKey, number | null>;
  /** Days of the period in the checklist. */
  splitDays: number;
  /** ERP − the departments; null without an ERP figure. */
  notSplit: number | null;
}

const add = (vals: (number | null)[]) => {
  const v = vals.filter((n): n is number => n !== null);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100 : null;
};

/** The checklist's days summed into the ERP's periods. */
export function splitPeriods(periods: LogPeriod[], days: HsmDelayDay[]): SplitPeriod[] {
  return periods.map((x) => {
    const mine = days.filter((d) => d.date >= x.fromDate && d.date <= x.toDate);
    const dept = Object.fromEntries(DEPTS.map((d) => [d.key, add(mine.map((m) => m[d.key]))])) as Record<DeptKey, number | null>;
    const split = add(DEPTS.map((d) => dept[d.key])) ?? 0;
    const notSplit = x.breakdownHrs === null ? null : Math.round((x.breakdownHrs - split) * 100) / 100;
    return { x, dept, splitDays: mine.length, notSplit };
  });
}

const f = (v: number | null | undefined) => (v === null || v === undefined ? '—' : fmtNum(v, 2));
const over = (n: number | null) => n !== null && n < 0;

export default function HsmBreakdownSplit({ data, delays, delaysError }: { data: LogSheetReport; delays: HsmDelaysReport | null; delaysError: string | null }) {
  const days = useMemo(() => delays?.days ?? [], [delays]);
  const rows = useMemo(() => splitPeriods(data.rows, days), [data.rows, days]);
  const t = useMemo(() => splitPeriods([data.totals], days)[0]!, [data.totals, days]);
  const categories = useMemo(() => rows.map((r) => r.x.label), [rows]);
  const series = useMemo<DrillSeries[]>(() => [
    ...DEPTS.map((d) => ({ id: d.key, name: d.name, token: d.token, type: 'column' as const, stack: 'h', data: rows.map((r) => r.dept[d.key]), dp: 2 })),
    // Not split yet in a quiet colour; a checklist above the ERP (below 0) is not drawn — the table says it.
    { id: 'notSplit', name: 'Not split yet', token: '--muted', type: 'column' as const, stack: 'h', data: rows.map((r) => (r.notSplit === null ? null : Math.max(0, r.notSplit))), dp: 2 },
  ], [rows]);
  const axes = useMemo(() => [{ title: 'h', unit: 'h', min: 0 }], []);

  return (
    <>
      <Stats items={[
        { label: 'Breakdown (ERP)', value: f(t.x.breakdownHrs), unit: 'h' },
        ...DEPTS.map((d) => ({ label: d.name, value: f(t.dept[d.key]), unit: 'h' })),
        { label: 'Not split yet', value: f(t.notSplit), unit: 'h', tone: over(t.notSplit) ? 'v-warn' : undefined,
          title: 'ERP breakdown − the checklist\'s three departments' },
        { label: 'Days split', value: String(t.splitDays), unit: `of ${t.x.days}`, title: 'Days of the period with a checklist entry' },
      ]} />
      {delaysError && <p className="v-warn">Department checklist not available: {delaysError}</p>}
      {delays?.logbook.connection === 'down' && <p className="v-warn">{delays.logbook.message}</p>}
      <DrillChart series={series} categories={categories} axes={axes}
        ariaLabel={`Breakdown by period: ${rows.map((r) => `${r.x.label} ${f(r.x.breakdownHrs)} h — ${DEPTS.map((d) => `${d.name.toLowerCase()} ${f(r.dept[d.key])}`).join(', ')}, not split ${f(r.notSplit)}`).join('; ')}`} />
      <div className="pd-table-wrap">
        <table className="grid pd-table" aria-label="Breakdown by period">
          <thead><tr>
            <th>Period</th><th className="r">Breakdown (h)</th>
            {DEPTS.map((d) => <th key={d.key} className="r">{d.name} (h)</th>)}
            <th className="r">Not split yet (h)</th><th className="r">Production (MT)</th>
          </tr></thead>
          <tbody>{rows.map((r) => <Row key={r.x.key} r={r} />)}</tbody>
          <tfoot><Row r={t} /></tfoot>
        </table>
      </div>
      <SourceBox
        sources={[
          { name: 'ERP', rows: [
            ['Table', 'ATTR_TRAN_DATA_HEAD ⋈ ATTR_TRAN_DATA_BODY'],
            ['Filter', "ENTITY 'MP' · DIV 'S1' · TNATURE 'PRLOG' · SERIES 'L6P'"],
            ['Rolling', 'TRAN_COLUMN_NAME1: ST001 = Online, ST002 = Offline'],
            ['Field', "ATTR_CODE = 'DELAY_HRS', 'PRODUCTION_MT' (value in ATTR_VALUE)"],
          ] },
          { name: 'Logbook', rows: [
            ['Form', 'HSM Delay Hours (Department wise)'],
            ['Field', 'Electrical / Mechanical / Operation / Other Delay (hrs), by the form\'s Date'],
          ] },
        ]}
        formula={[
          "Breakdown = Σ DELAY_HRS of the chosen rolling's entries (Both adds Online and Offline)",
          'Electrical, Mechanical, Operation, Others = Σ of the checklist\'s days in the period (one entry a day; a later one for the same date replaces it)',
          'Not split yet = Breakdown − (Electrical + Mechanical + Operation + Others); below 0 = the checklist has more hours than the ERP',
        ]}
      />
      {data.erp.connection === 'down' && <p className="v-warn">{data.erp.message}</p>}
    </>
  );
}

function Row({ r }: { r: SplitPeriod }) {
  const x = r.x;
  const bad = over(r.notSplit);
  return (
    <tr>
      <td><b>{x.label}</b>{x.days > 1 && x.key !== 'total' && <span className="pd-dim"> · {dm(x.fromDate)}–{dm(x.toDate)}</span>}</td>
      <td className="num r v-val"><b>{f(x.breakdownHrs)}</b></td>
      {DEPTS.map((d) => <td key={d.key} className="num r">{f(r.dept[d.key])}</td>)}
      <td className={`num r${bad ? ' v-warn' : ''}`} title={bad ? 'The checklist has more hours than the ERP' : undefined}>{f(r.notSplit)}</td>
      <td className="num r">{f(x.productionMt)}</td>
    </tr>
  );
}
