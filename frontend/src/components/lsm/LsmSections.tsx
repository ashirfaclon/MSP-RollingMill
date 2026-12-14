'use client';

/**
 * LSM · Sections rolled (the user, 14 Dec 2026: "showing the section part"), from the logbook's LSM Production Sheet.
 * Left: the last section entered — in the period, or before it when the period has none yet ("Last entry · 12 Dec").
 * Right: every section run dated in the period, newest first, with its date, shift and billet size. The sheet is filled
 * after the run (often the next day), so this is never the section rolling now — said under the panel.
 * Sections in the plant's names, as Finished stock by size: MC 125×65, A 65×65×6.
 * The title, the last section or a row opens the drill-down: the period's runs with the Data source and Formula boxes,
 * as every other panel (the user, 14 Dec 2026).
 */
import { useState } from 'react';
import Panel from '@/components/Panel';
import DrillDrawer from '@/components/drill/DrillDrawer';
import SourceBox from '@/components/drill/SourceBox';
import { dm, useSelection } from '@/services/hsmProduction';
import { rangeUrl, useApi, type LsmSectionRun, type LsmSectionsReport } from '@/services/hsmApi';
import './lsm.css';

const shiftText = (s: LsmSectionRun['shift']) => (s ? `${s} shift` : 'Shift not given');
const periodText = (r: LsmSectionsReport) => (r.from === r.to ? dm(r.from) : `${dm(r.from)} – ${dm(r.to)}`);

export function useLsmSections(dates: { from: string; to: string } | null) {
  const url = rangeUrl('/api/lsm/sections', dates);
  const s = useApi<LsmSectionsReport>(url);
  return { data: s.data && s.dataUrl === url ? s.data : null, error: s.error };
}

export default function LsmSections() {
  const { dates } = useSelection();
  const { data, error } = useLsmSections(dates);
  const [open, setOpen] = useState(false);
  const last = data?.last ?? null;
  const before = !!last && !!data && last.date < data.from;

  return (
    <>
    <Panel title="Sections rolled" sub="LSM Production Sheet" className="rm-panel" bodyClass="rm-body lsm-sec" onTitleClick={() => setOpen(true)}>
      {!data ? (
        error ? <p className="rm-empty">{error}</p> : <span className="skel skel--block" style={{ height: 120 }} role="status" aria-label="Loading" />
      ) : data.logbook.connection === 'down' ? (
        <p className="rm-empty">{data.logbook.message}</p>
      ) : (
        <>
          <div className="lsm-sec-grid">
            <button type="button" className="lsm-sec-last" aria-label="Last section entered" aria-haspopup="dialog"
              title="Sections rolled, with the data source" onClick={() => setOpen(true)}>
              <span className="lsm-sec-k">Last section entered</span>
              {last ? (
                <>
                  <b className="lsm-sec-name num">{last.section}</b>
                  <span className="lsm-sec-meta">
                    {last.billet ? <>Billet {last.billet} · </> : null}
                    {before ? <span className="rm-card-last">Last entry · {dm(last.date)}</span> : dm(last.date)} · {shiftText(last.shift)}
                  </span>
                </>
              ) : <b className="lsm-sec-name v-na">NA</b>}
            </button>
            <div className="lsm-sec-list">
              {data.runs.length === 0 ? (
                <p className="rm-empty">No section entered for {data.from === data.to ? dm(data.from) : 'this period'} yet.</p>
              ) : (
                <div className="lsm-sec-scroll">
                  <RunsTable runs={data.runs} onRow={() => setOpen(true)} />
                </div>
              )}
            </div>
          </div>
          <p className="rm-mb-note">Filled in the sheet after the run, often the next day — the last section entered, not the one rolling now.</p>
        </>
      )}
    </Panel>
    <DrillDrawer open={open} onClose={() => setOpen(false)} title="Sections rolled" sub={`LSM · ${data ? periodText(data) : ''}`}
      loading={!data && !error} error={error} hasData={!!data}>
      {data && <Content r={data} />}
    </DrillDrawer>
    </>
  );
}

function RunsTable({ runs, onRow, label = 'Sections rolled in the period' }: { runs: LsmSectionRun[]; onRow?: () => void; label?: string }) {
  return (
    <table className="grid pd-table" aria-label={label}>
      <thead><tr><th>Date</th><th>Shift</th><th>Section</th><th>Billet</th></tr></thead>
      <tbody>
        {runs.map((r, i) => (
          <tr key={i} className={onRow ? 'clickable' : undefined} onClick={onRow}>
            <td className="num">{dm(r.date)}</td>
            <td>{r.shift ?? '—'}</td>
            <td><b className="num">{r.section}</b></td>
            <td className="num">{r.billet ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Content({ r }: { r: LsmSectionsReport }) {
  return (
    <>
      <div className="pd-table-wrap">
        {r.runs.length === 0
          ? <p className="rm-empty">No section entered for {r.from === r.to ? dm(r.from) : 'this period'} yet.{r.last ? ` Last entered: ${r.last.section}, ${dm(r.last.date)} · ${shiftText(r.last.shift)}.` : ''}</p>
          : <RunsTable runs={r.runs} label="Sections rolled, every run of the period" />}
      </div>
      <SourceBox
        sources={[{ name: 'Logbook', rows: [
          ['Form', 'Light Structure Mill → LSM Production Sheet → PRODUCTION SHEET'],
          ['Field', 'Section, Billet Size, Date, Shift — Start Time only to place an entry with no shift'],
          ['Filter', 'Entries dated in the period with a section; an entry remarked "test" left out'],
        ] }]}
        formula={[
          'Run = back-to-back entries of one date and shift with the same section and billet',
          'Order = by date; within a date Day shift, then Night shift; within a shift the order the entries were filed (the typed times often have slips); shown newest first',
          'Last section entered = the latest run dated up to the end of the period (the month before it is looked at too)',
          'The sheet is filled after the run, often the next day: the last section entered, not the one rolling now',
          'Names as Finished stock by size: MC125X65 → MC 125×65, 110X110MM → 110×110 mm',
        ]}
      />
      {r.logbook.connection === 'down' && <p className="v-warn">{r.logbook.message}</p>}
    </>
  );
}
