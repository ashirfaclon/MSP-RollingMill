'use client';

/**
 * RMD Asset Health · Motor current drill-down, for the route / diverter or finishing drive group. Each drive has its own
 * chart (the plant, 21 Oct 2026), shown one at a time: pick the line, then the drive from a strip.
 *
 * Two kinds of window (the plant, 9 Dec 2026: "the data is minute-wise — show every reading"):
 *   Last 15 min / 1 h / 6 h   every reading as the historian stores it (about every 10 s), not averaged — motor
 *                             current or RPM (/api/rmd/motors), refreshed every 10 s. 6 h is one drive at a time.
 *   Period                    the dashboard's Duration: the mean current of every interval while the drive runs
 *                             (/api/rmd/current) — the health view, as before; current only.
 * Influx keeps no finer reading than ~10 s, so per-second data does not exist to show.
 */
import { useMemo, useState } from 'react';
import { axisFloor } from '@/lib/num';
import './asset.css';
import DrillDrawer, { Seg, Stats } from '@/components/drill/DrillDrawer';
import DrillChart, { fmtNum } from '@/components/drill/DrillChart';
import SourceBox, { type SourceSystem } from '@/components/drill/SourceBox';
import { useDrillRange } from '@/components/drill/useDrillRange';
import { rangeUrl, useApi, type RmdCurrentTrend, type RmdLive, type RmdMotorMetric, type RmdMotorTrend, type RmdStationNow, type RmdZoneId } from '@/services/hsmApi';

const NAME: Record<RmdZoneId, string> = { route: 'Route', finishing: 'Finishing' };
const LINE_TOKEN: Record<1 | 2, string> = { 1: '--s-prod', 2: '--s-order' };
const a = (v: number | null | undefined) => (v === null || v === undefined ? '—' : fmtNum(v, 0));
type Win = '15' | '60' | '360' | 'period';
const WINDOWS: { id: Win; label: string; title: string }[] = [
  { id: '15', label: '15 min', title: 'Last 15 minutes — every reading, about every 10 s' },
  { id: '60', label: '1 h', title: 'Last hour — every reading, about every 10 s' },
  { id: '360', label: '6 h', title: 'Last 6 hours — every reading of the drive picked, about every 10 s' },
  { id: 'period', label: 'Period', title: 'The dashboard\'s Duration — mean current per interval while running' },
];
const LIVE_MS = 10_000;
const AT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });

/** `zones`: several to choose from (Asset Health's All group) — a switch in the drawer, `zone` first. */
export default function RmdCurrentDrawer({ open, onClose, zone: first, zones }: { open: boolean; onClose: () => void; zone: RmdZoneId; zones?: RmdZoneId[] }) {
  const [picked, setPicked] = useState<RmdZoneId | null>(null);
  const zone = zones && picked && zones.includes(picked) ? picked : first;
  const [win, setWin] = useState<Win>('60');
  const [metric, setMetric] = useState<RmdMotorMetric>('current');
  const [line, setLine] = useState<1 | 2>(1);
  const [pick, setPick] = useState<string | null>(null);
  const r = useDrillRange(['selection'], 'selection', { grain: false });
  const period = win === 'period';
  const live = useApi<RmdLive>(open ? '/api/rmd/live' : null, LIVE_MS);
  const stations = useMemo(() => (live.data?.stations ?? []).filter((s) => s.zone === zone), [live.data, zone]);
  // The drive shown: the one picked on this line, else the first running now, else the first.
  const onLine = stations.filter((s) => s.line === line);
  const drive = onLine.find((s) => s.id === pick) ?? onLine.find((s) => s.on) ?? onLine[0] ?? null;

  const pBase = open && period ? rangeUrl('/api/rmd/current', r.dates) : null;
  const pUrl = pBase ? `${pBase}&zone=${zone}` : null;
  const trend = useApi<RmdCurrentTrend>(pUrl);
  const mUrl = open && !period && (win !== '360' || drive)
    ? `/api/rmd/motors?zone=${zone}&metric=${metric}&minutes=${win}${win === '360' && drive ? `&drive=${drive.id}` : ''}`
    : null;
  const motors = useApi<RmdMotorTrend>(mUrl, LIVE_MS);
  const cur = period ? trend : motors;
  const url = period ? pUrl : mUrl;
  const shownMetric = period ? 'current' : metric;

  const reset = () => setPick(null);
  return (
    <DrillDrawer open={open} onClose={onClose}
      title={`${NAME[zone]} · motor ${shownMetric === 'rpm' ? 'RPM' : 'current'}`}
      sub={`RMD · ${shownMetric === 'rpm' ? 'rpm' : 'A'}${period ? '' : ' · every reading, live'}`}
      controls={<>
        {zones && zones.length > 1 && <Seg label="Drive group" value={zone} onChange={(z) => { setPicked(z); reset(); }} options={zones.map((z) => ({ id: z, label: NAME[z] }))} />}
        <Seg label="Window" value={win} options={WINDOWS} onChange={setWin} />
        {!period && <Seg label="Reading" value={metric} options={[{ id: 'current', label: 'Current' }, { id: 'rpm', label: 'RPM' }]} onChange={setMetric} />}
        {period && r.controls}
      </>}
      loading={cur.loading && !cur.data} stale={!!cur.data && cur.dataUrl !== url} error={cur.error} hasData={!!cur.data || !period}>
      {period
        ? trend.data && <PeriodContent trend={trend.data} stations={stations} zone={zone} line={line} setLine={(l) => { setLine(l); reset(); }} pick={pick} setPick={setPick} />
        : <LiveContent data={motors.data && motors.dataUrl === mUrl ? motors.data : null} stations={stations} zone={zone} metric={metric} win={win}
            line={line} setLine={(l) => { setLine(l); reset(); }} drive={drive} setPick={setPick} />}
    </DrillDrawer>
  );
}

const nameOf = (zone: RmdZoneId, label: string) => (zone === 'route' ? `Stand ${label.replace(/^S/, '')}` : label);

function LineSeg({ lines, line, setLine }: { lines: (1 | 2)[]; line: 1 | 2; setLine: (l: 1 | 2) => void }) {
  return lines.length > 1
    ? <Seg label="Line" value={String(line) as '1' | '2'} options={lines.map((l) => ({ id: String(l) as '1' | '2', label: `Line ${l}` }))} onChange={(v) => setLine(Number(v) as 1 | 2)} />
    : null;
}

/** Every stored reading of the drive picked, over a rolling window, refreshed every 10 s. */
function LiveContent({ data, stations, zone, metric, win, line, setLine, drive, setPick }: {
  data: RmdMotorTrend | null; stations: RmdStationNow[]; zone: RmdZoneId; metric: RmdMotorMetric; win: Win;
  line: 1 | 2; setLine: (l: 1 | 2) => void; drive: RmdStationNow | null; setPick: (id: string) => void;
}) {
  const unit = metric === 'rpm' ? 'rpm' : 'A';
  const lines = ([1, 2] as const).filter((l) => stations.some((s) => s.line === l));
  const series = data?.series.find((s) => s.id === drive?.id) ?? null;
  const nowOf = (s: RmdStationNow) => (metric === 'rpm' ? s.rpm : s.currentA);
  const axes = useMemo(() => [{ title: unit, unit, min: 0 }], [unit]);
  const label = WINDOWS.find((w) => w.id === win)!.label;
  return (
    <>
      <Stats items={[
        { label: 'Latest reading', value: a(series?.latest?.[1]), unit: series?.latest ? `${unit} · ${AT.format(new Date(series.latest[0]))} IST` : unit },
        { label: `Highest · last ${label}`, value: a(series?.max), unit },
        { label: `Lowest · last ${label}`, value: a(series?.min), unit },
        { label: 'Readings', value: data?.everySeconds ? `every ${data.everySeconds} s` : '—', unit: 'as stored', title: 'Influx keeps one reading about every 10 s — nothing finer exists' },
      ]} />
      <LineSeg lines={lines} line={line} setLine={setLine} />
      <div className="ah-cur-pick" role="group" aria-label={`Line ${line} drives`}>
        {stations.filter((s) => s.line === line).map((s) => (
          <button key={s.id} type="button" className={`ah-cur-chip${drive?.id === s.id ? ' on' : ''}`} aria-pressed={drive?.id === s.id} onClick={() => setPick(s.id)}>
            <span className="ah-cur-chip-name">
              <span className={`pd-dot ${s.on === null ? 'pd-dot--na' : s.on ? 'pd-dot--ok' : 'pd-dot--off'}`} aria-hidden />
              {s.label}
            </span>
            <span className={`ah-cur-chip-v num ${nowOf(s) === null ? 'v-na' : 'v-val'}`}>{nowOf(s) === null ? '—' : `${a(nowOf(s))} ${unit}`}</span>
            <span className="ah-cur-chip-now">{s.on === null ? 'no live data' : s.on ? 'running' : 'off now'}</span>
          </button>
        ))}
      </div>
      {drive && (
        <section className="ah-cur-one" aria-label={`${nameOf(zone, drive.label)} motor ${metric === 'rpm' ? 'RPM' : 'current'}, every reading`}>
          <div className="ah-cur-head">
            <b>Line {drive.line} · {nameOf(zone, drive.label)}</b>
            <span className="num v-val">{series ? `${series.points.filter((p) => p[1] !== null).length} readings · last ${label}` : <span className="skel skel--text" role="status" aria-label="Loading" />}</span>
          </div>
          {series && series.points.length > 0
            ? <DrillChart
                series={[{ id: drive.id, name: `L${drive.line} ${drive.label}`, token: LINE_TOKEN[drive.line], type: 'line', data: series.points, dp: metric === 'rpm' ? 0 : 1 }]}
                axes={axes} height={280}
                ariaLabel={`Line ${drive.line} ${drive.label}: motor ${metric}, every stored reading over the last ${label}, latest ${a(series.latest?.[1])} ${unit}`} />
            : series && <p className="pd-empty">No reading stored in the last {label}.</p>}
        </section>
      )}
      <SourceBox sources={SOURCES(metric)[zone]} formula={[
        'Every reading as Influx stores it — about one every 10 s; nothing is averaged. Influx keeps nothing finer, so per-second readings do not exist',
        'The window rolls with the clock and refreshes every 10 s; only the newest readings are fetched each time',
        'A gap in the line = no reading stored for over a minute',
        'Drag across the chart to zoom in; 6 h is one drive at a time',
        'The Period window keeps the per-minute view over the dashboard\'s Duration',
      ]} />
      {data?.connection === 'down' && <p className="v-warn">{data.message}</p>}
    </>
  );
}

/** The dashboard's period: the mean current of every interval while the drive runs — the health view. */
function PeriodContent({ trend, stations, zone, line, setLine, pick, setPick }: {
  trend: RmdCurrentTrend; stations: RmdStationNow[]; zone: RmdZoneId; line: 1 | 2; setLine: (l: 1 | 2) => void; pick: string | null; setPick: (id: string) => void;
}) {
  const nowOf = new Map(stations.map((s) => [s.id, s]));
  const running = stations.filter((s) => s.on && s.currentA !== null);
  const avgNow = running.length ? running.reduce((t, s) => t + s.currentA!, 0) / running.length : null;
  const lines = ([1, 2] as const).filter((l) => trend.series.some((s) => s.line === l));
  const drives = trend.series.filter((s) => s.line === line);
  const sel = drives.find((s) => s.id === pick) ?? drives.find((s) => s.meanA !== null) ?? drives[0] ?? null;
  // One amp scale for every drive of the group, so switching drives keeps the scale.
  const [floor, top] = useMemo(() => {
    const vals = trend.series.flatMap((s) => s.points.map((p) => p[1])).filter((v): v is number => v !== null);
    return [axisFloor(vals), vals.length ? Math.ceil(Math.max(...vals, 0) / 50) * 50 : undefined];
  }, [trend.series]);
  const axes = useMemo(() => [{ title: 'A', unit: 'A', min: floor, max: top }], [floor, top]);
  const minutes = Math.round(trend.bucketSeconds / 60);
  return (
    <>
      <Stats items={[
        { label: 'Average now', value: a(avgNow), unit: 'A · running drives', tone: avgNow === null ? 'v-na' : undefined },
        { label: 'Running now', value: stations.length ? `${running.length} of ${stations.length}` : '—' },
      ]} />
      <LineSeg lines={lines} line={line} setLine={setLine} />
      <div className="ah-cur-pick" role="group" aria-label={`Line ${line} drives`}>
        {drives.map((s) => {
          const n = nowOf.get(s.id);
          return (
            <button key={s.id} type="button" className={`ah-cur-chip${sel?.id === s.id ? ' on' : ''}`} aria-pressed={sel?.id === s.id} onClick={() => setPick(s.id)}>
              <span className="ah-cur-chip-name">
                <span className={`pd-dot ${!n || n.on === null ? 'pd-dot--na' : n.on ? 'pd-dot--ok' : 'pd-dot--off'}`} aria-hidden />
                {s.label}
              </span>
              <span className={`ah-cur-chip-v num ${s.meanA === null ? 'v-na' : 'v-val'}`}>{s.meanA === null ? '—' : `${a(s.meanA)} A`}</span>
              <span className="ah-cur-chip-now">{!n || n.on === null ? 'no live data' : n.on ? `now ${a(n.currentA)} A` : 'off now'}</span>
            </button>
          );
        })}
      </div>
      {sel && (
        <section className="ah-cur-one" aria-label={`${nameOf(zone, sel.label)} motor current`}>
          <div className="ah-cur-head">
            <b>Line {sel.line} · {nameOf(zone, sel.label)}</b>
            <span className={`num ${sel.meanA === null ? 'v-na' : 'v-val'}`}>{sel.meanA === null ? 'Did not run in the period' : `average ${a(sel.meanA)} A while running`}</span>
          </div>
          <DrillChart
            series={[{ id: sel.id, name: `L${sel.line} ${sel.label}`, token: LINE_TOKEN[sel.line], type: 'line', data: sel.points, dp: 1 }]}
            axes={axes}
            height={280}
            ariaLabel={`Line ${sel.line} ${sel.label}: motor current while running, ${minutes}-minute intervals, average ${a(sel.meanA)} A`}
          />
        </section>
      )}
      <SourceBox sources={SOURCES('current')[zone]} formula={[
        'Current counts only while the drive runs: status and current are averaged per minute, and a minute counts when the drive ran all of it',
        `Trend = mean current of each ${minutes}-minute interval while running; a gap while stopped`,
        'For every reading (about every 10 s) pick 15 min, 1 h or 6 h',
        'Average now = mean current of the drives running now',
        'Day = 09:00 IST → 09:00 IST',
      ]} />
      {trend.connection === 'down' && <p className="v-warn">{trend.message}</p>}
    </>
  );
}

const SOURCES = (metric: RmdMotorMetric): Record<RmdZoneId, SourceSystem[]> => {
  const rpm = metric === 'rpm';
  return {
    route: [{
      name: 'Influx',
      rows: [
        ['Tag', rpm ? 'SPEED_FB_S1 … S8 (line 1), SPEED_FB_S1 … S6 (line 2)' : 'CURRENT_FB_S1 … S8 (line 1), CURRENT_FB_S1 … S6 (line 2); RUNNING_STATUS_S1 … for running'],
        ['Filter', "_measurement = 'TMT-RMD', Unit = 'CR Mill1/2', Group = 'M1' (line 1), 'M2' (line 2)"],
      ],
    }],
    finishing: [
      {
        name: 'Influx · line 1',
        rows: [
          ['Tag', rpm ? 'SPD_FB_FS, SPD_FB_PR1, SPD_FB_PR2, SPD_FB_TB1, SPD_FB_TB2' : 'CUR_FB_FS, CUR_FB_PR1, CUR_FB_PR2, CUR_FB_TB1, CUR_FB_TB2; RUNNING_STATUS_FS … for running'],
          ['Filter', "_measurement = 'TMT-RMD', Unit = 'Line-1', Group = 'M1'"],
        ],
      },
      {
        name: 'Influx · line 2',
        rows: [
          ['Tag', rpm ? 'CS_RPM, Pinch_Roll_Pre_RPM, Pinch_Roll_Post_RPM, Tail_Break_01_RPM, Tail_Break_02_RPM' : 'CS_Current, Pinch_Roll_Pre_Current, Pinch_Roll_Post_Current, Tail_Break_01_Current, Tail_Break_02_Current; …_On_Off for running'],
          ['Filter', "_measurement = 'TMT-RMD', Unit = 'Line-2', Group = 'General'"],
        ],
      },
    ],
  };
};
