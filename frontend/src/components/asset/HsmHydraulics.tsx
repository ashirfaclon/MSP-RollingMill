'use client';

/**
 * HSM Asset Health's hydraulic power pack and pump house cards (the user, 7 Dec 2026), from two daily logbook
 * forms built from the plant's sheet (PENDING HSM.xlsx):
 *   HSM Mechanical → Media System Daily Checklist — six power packs (Roughing HP, Roughing LP, Vertical Edger:
 *     roughing; Finishing LP, Finishing HP 1, Finishing HP 2: finishing): tank oil level %, oil °C, pressure bar.
 *   HSM Mechanical → Pump House Checklist — twelve pumps, bar; pumps 1, 2, 3, 8, 9, 10 feed the mill (summed),
 *     the rest the cooling tower (recorded only).
 * Cards (agreed with the user): Lowest tank oil level, Highest pack oil temp (the sheet says "lower"; the user chose
 * highest — overheating is the risk), Lowest system pressure — each over the group's packs at their latest reading
 * of the period — and Pump house 0–4 bar sum of the period's latest entry, whole mill whatever the group. No limits
 * or alerts yet (the user).
 */
import { fixed } from '@/lib/num';
import { dm } from '@/services/hsmProduction';
import DrillDrawer, { Stats } from '@/components/drill/DrillDrawer';
import SourceBox from '@/components/drill/SourceBox';
import KpiCard from '@/components/visualization/KpiCard';
import { rangeUrl, useApi, type HsmHydraulicsReport, type HsmLatestPack, type HsmMediaEntry, type HsmPowerPack } from '@/services/hsmApi';
import { lastFigure, useLastEntry } from '@/services/lastEntry';
import { useState } from 'react';

type StandGroup = 'roughing' | 'finishing';
const URL_PATH = '/api/hsm/hydraulics';
const MEDIA_FORM = 'HSM → HSM Mechanical → Media System Daily Checklist';
const PUMP_FORM = 'HSM → HSM Mechanical → Pump House Checklist';

type Measure = 'levelPct' | 'tempC' | 'pressureBar';
/** The pack with the lowest (or highest) reading of `m`, and the reading. */
function pick<T extends HsmPowerPack>(packs: T[], m: Measure, highest: boolean): { v: number; p: T } | null {
  let best: { v: number; p: T } | null = null;
  for (const p of packs) {
    const v = p[m];
    if (v !== null && (!best || (highest ? v > best.v : v < best.v))) best = { v, p };
  }
  return best;
}

function figuresOf(r: HsmHydraulicsReport | null, groups: StandGroup[] | null) {
  const packs = r && groups ? r.latestPacks.filter((p) => groups.includes(p.group)) : [];
  return {
    packs,
    level: pick(packs, 'levelPct', false),
    temp: pick(packs, 'tempC', true),
    pressure: pick(packs, 'pressureBar', false),
    pumps: r?.latestPumps ?? null,
  };
}
const where = (x: { p: HsmLatestPack } | null) => (x ? { name: x.p.pack, when: dm(x.p.date) } : null);

export function useHsmHydraulics(groups: StandGroup[] | null, dates: { from: string; to: string } | null) {
  const url = rangeUrl(URL_PATH, dates);
  const s = useApi<HsmHydraulicsReport>(url);
  const report = s.data && s.dataUrl === url ? s.data : null;
  const f = figuresOf(report, groups);
  // Nothing in the period: the last day each form was filled (as the other Asset Health cards).
  const lastMedia = useLastEntry<HsmHydraulicsReport>(URL_PATH, !!groups && !!report && f.packs.length === 0, report?.lastDate, dates?.from);
  const lastPump = useLastEntry<HsmHydraulicsReport>(URL_PATH, !!report && !f.pumps, report?.lastPumpDate, dates?.from);
  const lm = figuresOf(lastMedia.data, groups);
  const lastOf = (x: { v: number; p: HsmLatestPack } | null, m: Measure, highest: boolean, dp: number) => {
    const l = lastFigure(x?.v ?? null, lastMedia, (d) => pick(figuresOf(d, groups).packs, m, highest)?.v ?? null, (n) => fixed(n, dp));
    const lp = pick(lm.packs, m, highest);
    return l && lp ? { ...l, where: { name: lp.p.pack } } : l;
  };
  return {
    report, loading: !s.data && !s.error, error: s.error, ...f,
    levelLast: lastOf(f.level, 'levelPct', false, 0),
    tempLast: lastOf(f.temp, 'tempC', true, 0),
    pressureLast: lastOf(f.pressure, 'pressureBar', false, 1),
    pumpLast: lastFigure(f.pumps?.millSumBar ?? null, lastPump, (d) => d.latestPumps?.millSumBar ?? null, (n) => fixed(n, 1)),
  };
}
export type HsmHydraulics = ReturnType<typeof useHsmHydraulics>;

const Source = ({ form, fields, formula }: { form: string; fields: string; formula: string[] }) => (
  <SourceBox sources={[{ name: 'Logbook', rows: [['Form', form], ['Field', fields]] }]} formula={formula} />
);
const cell = (v: number | null, dp: number) => (v === null ? '—' : fixed(v, dp));
const at = (x: { v: number; p: HsmPowerPack } | null, dp: number) => (x ? `${fixed(x.v, dp)} · ${x.p.pack}` : '—');

/** The four cards, in one row under the condition cards; each opens its form's drill-down. */
export function HsmHydraulicsCards({ h, groups, title }: { h: HsmHydraulics; groups: StandGroup[] | null; title: string }) {
  const [open, setOpen] = useState<'media' | 'pumps' | null>(null);
  const noPack = groups ? (!!h.report && !h.report.lastDate) : 'No power pack in this group';
  const canMedia = !!groups && !!h.report;
  const media = canMedia ? { onOpen: () => setOpen('media'), openLabel: 'Each power pack: oil level, oil temperature, pressure' } : {};
  return (
    <section className="rm-strip ah-strip ah-strip--four" aria-label="Hydraulic power packs and pump house">
      <KpiCard label="Lowest tank oil level" value={h.level ? fixed(h.level.v, 0) : 'NA'} unit="%" note="" series="hold"
        loading={!!groups && h.loading} noEntries={h.level ? false : noPack} lastEntry={h.levelLast} where={where(h.level)} {...media} />
      <KpiCard label="Highest pack oil temp" value={h.temp ? fixed(h.temp.v, 0) : 'NA'} unit="°C" note="" series="hold"
        loading={!!groups && h.loading} noEntries={h.temp ? false : noPack} lastEntry={h.tempLast} where={where(h.temp)} {...media} />
      <KpiCard label="Lowest system pressure" value={h.pressure ? fixed(h.pressure.v, 1) : 'NA'} unit="bar" note="" series="hold"
        loading={!!groups && h.loading} noEntries={h.pressure ? false : noPack} lastEntry={h.pressureLast} where={where(h.pressure)} {...media} />
      <KpiCard label="Pump house 0–4 bar sum" value={h.pumps?.millSumBar != null ? fixed(h.pumps.millSumBar, 1) : 'NA'} unit="bar" note="" series="hold"
        loading={h.loading} noEntries={!!h.report && !h.report.lastPumpDate} lastEntry={h.pumpLast}
        where={h.pumps ? { name: `${h.pumps.millFilled} of 6 mill pumps`, when: dm(h.pumps.date) } : null}
        {...(h.report ? { onOpen: () => setOpen('pumps'), openLabel: 'Each pump\'s pressure' } : {})} />
      <MediaDrawer open={open === 'media'} onClose={() => setOpen(null)} h={h} title={title} groups={groups} />
      <PumpDrawer open={open === 'pumps'} onClose={() => setOpen(null)} h={h} />
    </section>
  );
}

/** One day's lowest level, highest temperature and lowest pressure among the group's packs. */
function dayFigures(e: HsmMediaEntry, groups: StandGroup[]) {
  const packs = e.packs.filter((p) => groups.includes(p.group));
  return { level: pick(packs, 'levelPct', false), temp: pick(packs, 'tempC', true), pressure: pick(packs, 'pressureBar', false) };
}

function MediaDrawer({ open, onClose, h, title, groups }: { open: boolean; onClose: () => void; h: HsmHydraulics; title: string; groups: StandGroup[] | null }) {
  const days = h.report && groups ? [...h.report.mediaEntries].reverse() : [];
  return (
    <DrillDrawer open={open} onClose={onClose} title={`${title} · hydraulic power packs`} sub="HSM · media system · %, °C, bar"
      loading={h.loading} error={h.error} hasData={!!h.report}>
      {h.report && (
        <>
          <Stats items={[
            { label: 'Lowest tank oil level', value: h.level ? fixed(h.level.v, 0) : 'NA', unit: h.level ? `% · ${h.level.p.pack}` : '%', tone: h.level ? undefined : 'v-na' },
            { label: 'Highest oil temp', value: h.temp ? fixed(h.temp.v, 0) : 'NA', unit: h.temp ? `°C · ${h.temp.p.pack}` : '°C', tone: h.temp ? undefined : 'v-na' },
            { label: 'Lowest system pressure', value: h.pressure ? fixed(h.pressure.v, 1) : 'NA', unit: h.pressure ? `bar · ${h.pressure.p.pack}` : 'bar', tone: h.pressure ? undefined : 'v-na' },
          ]} />
          <div className="pd-table-wrap">
            <table className="grid pd-table" aria-label="Each power pack at its latest reading">
              <thead><tr><th>Power pack</th><th className="r">Tank oil level (%)</th><th className="r">Oil temp (°C)</th><th className="r">System pressure (bar)</th><th>Remark</th><th>Reading</th></tr></thead>
              <tbody>
                {h.packs.length === 0
                  ? <tr><td colSpan={6} className="v-na">No reading in this period</td></tr>
                  : h.packs.map((p) => (
                    <tr key={p.pack}>
                      <td><b>{p.pack}</b></td>
                      <td className="num r">{cell(p.levelPct, 0)}</td>
                      <td className="num r">{cell(p.tempC, 0)}</td>
                      <td className="num r">{cell(p.pressureBar, 1)}</td>
                      <td>{p.remark ?? '—'}</td>
                      <td>{dm(p.date)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {days.length > 1 && groups && (
            <div className="pd-table-wrap">
              <table className="grid pd-table" aria-label="Every checklist of the period">
                <thead><tr><th>Date</th><th>Lowest oil level (%)</th><th>Highest oil temp (°C)</th><th>Lowest pressure (bar)</th><th>Checked by</th></tr></thead>
                <tbody>
                  {days.map((e) => {
                    const d = dayFigures(e, groups);
                    return (
                      <tr key={e.date}>
                        <td>{dm(e.date)}</td>
                        <td>{at(d.level, 0)}</td>
                        <td>{at(d.temp, 0)}</td>
                        <td>{at(d.pressure, 1)}</td>
                        <td>{e.checkedBy ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Source form={MEDIA_FORM}
            fields="each power pack's tank oil level (%), oil temperature (°C), system pressure (bar) and remark — Roughing HP, Roughing LP, Vertical Edger, Finishing LP, Finishing HP 1, Finishing HP 2 — by the form's date"
            formula={[
              'Each power pack\'s latest reading of the period; Roughing = Roughing HP, Roughing LP, Vertical Edger; Finishing = Finishing LP, HP 1, HP 2',
              'Lowest tank oil level and lowest system pressure = the lowest of those packs',
              'Highest oil temp = the hottest of those packs',
              'Entries with "test" in a remark or Checked by are left out',
            ]} />
          {h.report.logbook.connection === 'down' && <p className="v-warn">{h.report.logbook.message}</p>}
        </>
      )}
    </DrillDrawer>
  );
}

function PumpDrawer({ open, onClose, h }: { open: boolean; onClose: () => void; h: HsmHydraulics }) {
  const latest = h.pumps;
  const days = h.report ? [...h.report.pumpEntries].reverse() : [];
  return (
    <DrillDrawer open={open} onClose={onClose} title="Pump house · pump pressure" sub="HSM · whole mill · bar (0–4)"
      loading={h.loading} error={h.error} hasData={!!h.report}>
      {h.report && (
        <>
          <Stats items={[
            { label: 'Mill pumps sum', value: latest?.millSumBar != null ? fixed(latest.millSumBar, 1) : 'NA', unit: latest ? `bar · ${dm(latest.date)}` : 'bar', tone: latest ? undefined : 'v-na' },
            { label: 'Mill pumps filled', value: latest ? String(latest.millFilled) : 'NA', unit: 'of 6', tone: latest ? undefined : 'v-na' },
            { label: 'Checklists', value: String(h.report.pumpEntries.length), unit: 'in the period' },
          ]} />
          <div className="pd-table-wrap">
            <table className="grid pd-table" aria-label="Each pump at the latest checklist">
              <thead><tr><th>Pump</th><th>Feeds</th><th className="r">Pressure (bar)</th></tr></thead>
              <tbody>
                {!latest
                  ? <tr><td colSpan={3} className="v-na">No reading in this period</td></tr>
                  : latest.pumps.map((p) => (
                    <tr key={p.pump}>
                      <td><b>Pump {p.pump}</b></td>
                      <td>{p.toMill ? 'Mill · in the sum' : 'Cooling tower · record only'}</td>
                      <td className="num r">{cell(p.bar, 1)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {days.length > 1 && (
            <div className="pd-table-wrap">
              <table className="grid pd-table" aria-label="Every pump house checklist of the period">
                <thead><tr><th>Date</th><th className="r">Mill pumps sum (bar)</th><th className="r">Pumps filled</th><th>Checked by</th><th>Remarks</th></tr></thead>
                <tbody>
                  {days.map((e) => (
                    <tr key={e.date}>
                      <td>{dm(e.date)}</td>
                      <td className="num r">{cell(e.millSumBar, 1)}</td>
                      <td className="num r">{e.millFilled} of 6</td>
                      <td>{e.checkedBy ?? '—'}</td>
                      <td>{e.remarks ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Source form={PUMP_FORM}
            fields="Pump 1–12 pressure (bar, 0–4) — pumps 1, 2, 3, 8, 9, 10 to the mill; 4, 5, 6, 7, 11, 12 to the cooling tower — by the form's date"
            formula={[
              'The latest checklist of the period with a mill pump filled',
              'Pump house 0–4 bar sum = pump 1 + 2 + 3 + 8 + 9 + 10 (the sheet\'s SUM); a blank pump is left out',
              'Cooling tower pumps 4, 5, 6, 7, 11, 12 are shown for record only, not summed',
              'The same for every drive group: the pump house serves the whole mill',
              'Entries with "test" in Remarks or Checked by are left out',
            ]} />
          {h.report.logbook.connection === 'down' && <p className="v-warn">{h.report.logbook.message}</p>}
        </>
      )}
    </DrillDrawer>
  );
}
