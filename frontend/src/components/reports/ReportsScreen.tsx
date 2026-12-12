'use client';

/**
 * Reports — the Report Builder for one mill (docs/REPORT_BUILDER_PLAN.md).
 *
 * The builder is the MSP Pellet dashboard's screen (public/report-builder/index.html, copied as it is but for the marked
 * shift edits) shown here in a frame, as Pellet does: a 3,000-line spreadsheet with its own selection, undo and keyboard
 * handling is kept whole rather than re-cut into React. What this page owns is the join to the dashboard — the frame
 * calls our API through window.__reportsBridge, so every request carries the signed-in session and goes to
 * /api/reports/<this mill>/…, where per-mill access is checked.
 *
 * The frame follows the dashboard's dark / light switch; an imported Excel sheet stays white paper in both.
 */
import { useEffect, useRef } from 'react';
import { authHeader } from '@/auth/session';
import { API_BASE } from '@/services/apiBase';
import { useGlobalSel } from '@/state/globalSel';
import type { MillId } from '@/config/navigation';
import './reports.css';

declare global {
  interface Window {
    __reportsBridge?: {
      apiUrl: (path: string) => string;
      fetch: (input: string, init?: RequestInit) => Promise<Response>;
      /** The mill this page is for: the builder reads and saves only its reports. */
      mill: () => MillId;
      theme: () => string;
    };
  }
}

/** Bumped when the builder's files change, so a browser never keeps an old copy. */
const BUILDER_VERSION = '2026-12-12';

/** Read by the frame at call time, so it always sees the page's current mill and theme. */
let currentMill: MillId = 'rmd';
let currentTheme = 'dark';

export default function ReportsScreen({ mill }: { mill: MillId }) {
  const sel = useGlobalSel();
  currentMill = mill;
  currentTheme = sel.theme;
  const frame = useRef<HTMLIFrameElement>(null);
  // Set during render, not in an effect: the frame's script reads it as soon as it loads.
  if (typeof window !== 'undefined' && !window.__reportsBridge) {
    window.__reportsBridge = {
      apiUrl: (path) => `${API_BASE}${path}`,
      fetch: (input, init = {}) => window.fetch(input, { ...init, cache: 'no-store', headers: { ...(init.headers as Record<string, string> | undefined), ...authHeader() } }),
      mill: () => currentMill,
      theme: () => currentTheme,
    };
  }
  // A theme switch while the page is open: same origin, so the frame's root is ours to set.
  useEffect(() => {
    try { const d = frame.current?.contentDocument; if (d?.documentElement) d.documentElement.dataset.theme = sel.theme; } catch { /* frame not loaded yet: it reads theme() itself */ }
  }, [sel.theme]);

  return (
    <section className="rep-page">
      {/* keyed by mill: another mill is a fresh builder with that mill's sources and library */}
      <iframe key={mill} ref={frame} className="rep-frame" title={`Reports · ${mill.toUpperCase()}`} src={`/report-builder/index.html?v=${BUILDER_VERSION}&mill=${mill}`} />
    </section>
  );
}
