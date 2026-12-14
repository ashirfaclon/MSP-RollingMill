'use client';

/**
 * LSM · Sections rolled (the user, 14 Dec 2026: "showing the section part"), from the logbook's LSM Production Sheet.
 * Left: the last section entered — in the period, or before it when the period has none yet ("Last entry · 12 Dec").
 * Right: every section run dated in the period, newest first, with its date, shift and billet size. The sheet is filled
 * after the run (often the next day), so this is never the section rolling now — said under the panel.
 * Sections in the plant's names, as Finished stock by size: MC 125×65, A 65×65×6.
 */
import Panel from '@/components/Panel';
import { dm, useSelection } from '@/services/hsmProduction';
import { rangeUrl, useApi, type LsmSectionRun, type LsmSectionsReport } from '@/services/hsmApi';
import './lsm.css';

const shiftText = (s: LsmSectionRun['shift']) => (s ? `${s} shift` : 'Shift not given');

export function useLsmSections(dates: { from: string; to: string } | null) {
  const url = rangeUrl('/api/lsm/sections', dates);
  const s = useApi<LsmSectionsReport>(url);
  return { data: s.data && s.dataUrl === url ? s.data : null, error: s.error };
}

export default function LsmSections() {
  const { dates } = useSelection();
  const { data, error } = useLsmSections(dates);
  const last = data?.last ?? null;
  const before = !!last && !!data && last.date < data.from;

  return (
    <Panel title="Sections rolled" sub="LSM Production Sheet" className="rm-panel" bodyClass="rm-body lsm-sec">
      {!data ? (
        error ? <p className="rm-empty">{error}</p> : <span className="skel skel--block" style={{ height: 120 }} role="status" aria-label="Loading" />
      ) : data.logbook.connection === 'down' ? (
        <p className="rm-empty">{data.logbook.message}</p>
      ) : (
        <>
          <div className="lsm-sec-grid">
            <div className="lsm-sec-last" aria-label="Last section entered">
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
            </div>
            <div className="lsm-sec-list">
              {data.runs.length === 0 ? (
                <p className="rm-empty">No section entered for {data.from === data.to ? dm(data.from) : 'this period'} yet.</p>
              ) : (
                <div className="lsm-sec-scroll">
                  <table className="grid pd-table" aria-label="Sections rolled in the period">
                    <thead><tr><th>Date</th><th>Shift</th><th>Section</th><th>Billet</th></tr></thead>
                    <tbody>
                      {data.runs.map((r, i) => (
                        <tr key={i}>
                          <td className="num">{dm(r.date)}</td>
                          <td>{r.shift ?? '—'}</td>
                          <td><b className="num">{r.section}</b></td>
                          <td className="num">{r.billet ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
          <p className="rm-mb-note">Filled in the sheet after the run, often the next day — the last section entered, not the one rolling now.</p>
        </>
      )}
    </Panel>
  );
}
