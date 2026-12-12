/**
 * A table that has not arrived yet (the user, 12 Dec 2026: "put a better loader … for all loaders"; after MSP Pellet's
 * alert tables): a header and rows of bars in the table's own columns — a name first, figures after — instead of a
 * "Loading…" line, so the panel keeps its size and nothing moves when the real rows come in.
 */
import type { CSSProperties } from 'react';

/** Uneven widths: a column of identical bars reads as a fault, not as loading. */
const WIDTHS = ['72%', '58%', '84%', '64%', '76%', '52%', '68%', '80%'];

export default function SkeletonTable({ rows = 6, cols = 5, label = 'Loading' }: { rows?: number; cols?: number; label?: string }) {
  const style = { '--skel-cols': `minmax(0, 2fr) repeat(${Math.max(cols - 1, 0)}, minmax(0, 1fr))` } as CSSProperties;
  const row = (r: number, head = false) => (
    <div key={head ? 'h' : r} className={`skel-table-row${head ? ' skel-table-row--head' : ''}`}>
      {Array.from({ length: cols }, (_, c) => (
        <span key={c} className={`skel${c ? ' r' : ''}`} style={{ width: head ? (c ? '55%' : '35%') : WIDTHS[(r * 3 + c) % WIDTHS.length] }} />
      ))}
    </div>
  );
  return (
    <div className="skel-table" style={style} role="status" aria-busy="true" aria-label={label}>
      {row(0, true)}
      {Array.from({ length: rows }, (_, r) => row(r))}
    </div>
  );
}
