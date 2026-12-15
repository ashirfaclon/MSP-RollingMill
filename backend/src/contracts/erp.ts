/** GET /api/hsm/logsheet, /sizes, /orders, /stock — computed from the ERP cache. */
import type { ErpMeta, Grain } from './common';

/** Log-sheet sums for one day or one period. MT/pcs values are null when no day in it has an entry. */
export interface LogPeriod {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  days: number;
  /** Days with at least one log-sheet voucher. */
  entryDays: number;
  entries: number;
  inputMt: number | null;
  inputPcs: number | null;
  productionMt: number | null;
  productionPcs: number | null;
  primeMt: number | null;
  defectiveMt: number | null;
  rollingDefectMt: number | null;
  burningLossMt: number | null;
  endCutMt: number | null;
  missRollMt: number | null;
  rejectMt: number | null;
  /** CCM_BY_PASSMT, HSM_BYPASS_MT — billets cast and not rolled in the HSM (Online entries only, so far). */
  ccmBypassMt: number | null;
  hsmBypassMt: number | null;
  /** TOTAL_CAST_QTY — what the ERP's CCM_BYPASS_PERCENTAGE / HSM_BYPASS_PERCENTAGE divide by (the user, 27 Nov 2026). */
  castMt: number | null;
  /**
   * The ERP's own % (the user, 27 Nov 2026 — "from the ERP, not calculated"): ROLLING_DEFECT_PERCENTAGE,
   * CCM_BYPASS_PERCENTAGE, HSM_BYPASS_PERCENTAGE of the entry, as filed. Over several entries — a week, or Online and
   * Offline together — each entry's % weighted by what it is a % of (PRODUCTION_MT; TOTAL_CAST_QTY). Null with none.
   */
  rollingDefectPct: number | null;
  ccmBypassPct: number | null;
  hsmBypassPct: number | null;
  /** DELAY_HRS — breakdown hours, as LSM's (performance.xlsx, the user, 25 Nov 2026). */
  breakdownHrs: number | null;
  /** input − production. */
  massDiffMt: number | null;
  /** Σ production ÷ Σ input × 100. */
  yieldPct: number | null;
  /** Finished strip received into stores (PROD_TRAN F-items). */
  storesMt: number | null;
  /** input − (production + the four losses); 0 when the log sheet balances. */
  balanceGapMt: number | null;
  /** production − (prime + defective + rolling defect). */
  qualityGapMt: number | null;
  /** production − stores receipts. */
  storesGapMt: number | null;
  /** Entry days on which each check held within CHECK_TOLERANCE_MT. */
  balanceOkDays: number;
  qualityOkDays: number;
  storesOkDays: number;
}

export interface LogSheetReport {
  from: string;
  to: string;
  grain: Grain;
  /** The rolling the figures are for: Online (ST001), Offline (ST002) or both (the Rolling switch). */
  mode: import('./rmd').RmdMode;
  erp: ErpMeta;
  rows: LogPeriod[];
  totals: LogPeriod;
}

export interface SizeRow {
  key: string;
  label: string;
  width: string;
  thickness: number | null;
  defective: boolean;
  producedMt: number;
  dispatchedMt: number;
  /** Dispatched on a sale line that names its sales order. */
  dispatchedWithOrderMt: number;
  /** ERP item codes merged into this size ("Direct" and plain variants of one spec). */
  items: { code: string; name: string }[];
}

export interface SizeReport {
  from: string;
  to: string;
  erp: ErpMeta;
  rows: SizeRow[];
  totals: { producedMt: number; dispatchedMt: number; dispatchedWithOrderMt: number };
  /** Non-strip receipts (end cuts, miss-roll strip, mill scale) — shown, not mixed into sizes. */
  byProducts: { code: string; name: string; mt: number }[];
}

export interface OrderPeriod {
  key: string;
  label: string;
  fromDate: string;
  toDate: string;
  lines: number;
  orderedMt: number;
  executedMt: number;
  cancelledMt: number;
  pendingMt: number;
}

export interface OpenLine {
  orderNo: string;
  line: number;
  date: string;
  client: string;
  size: string;
  qtyMt: number;
  executedMt: number;
  pendingMt: number;
  ageDays: number;
  due: string | null;
  overdue: boolean;
}

export interface OrdersReport {
  from: string;
  to: string;
  grain: Grain;
  /** Plant date the open book and ages are counted at. */
  asOf: string;
  erp: ErpMeta;
  /** Orders PLACED in the range, per period of their order date. */
  rows: OrderPeriod[];
  totals: OrderPeriod;
  /** Every line still open in the ERP today, whatever its order date. */
  open: {
    lines: number;
    pendingMt: number;
    overdueLines: number;
    overdueMt: number;
    ages: { label: string; lines: number; pendingMt: number }[];
    byClient: { client: string; lines: number; pendingMt: number }[];
    list: OpenLine[];
  };
}

export interface StockSize {
  item: string;
  label: string;
  defective: boolean;
  openingMt: number;
  inMt: number;
  outMt: number;
  stockMt: number;
}

export interface StockReport {
  /** Plant date the stock is counted to (inclusive). */
  asOf: string;
  erp: ErpMeta;
  /**
   * Where the count starts. `ledger`: the plant's stock rule — every entry since the ledger's
   * first one, which carries the opening (the true stock). `opening` / `ledger-start`: the
   * earlier count from a year's opening, or from 0 at go-live (caches synced before 12 Oct 2026).
   */
  basis: { kind: 'ledger' | 'opening' | 'ledger-start'; year: string; from: string };
  totals: { openingMt: number; inMt: number; outMt: number; stockMt: number };
  byType: { type: string; label: string; inMt: number; outMt: number }[];
  sizes: StockSize[];
  /** Sizes below zero — more dispatched than received since `basis.from`. */
  negative: { sizes: number; mt: number };
  /**
   * Stock level at the end of each day, `basis.from` → `asOf`, and what moved it: `producedMt` the
   * production received (PROD — the day's production), `dispatchedMt` the sales issued (SALE),
   * `otherMt` the net of every other entry (M2M item-to-item transfers in − out, sales returns,
   * adjustments). The plant, 15 Dec 2026: received must be the day's production, so transfers
   * between sizes (in and out on the same day) are not counted as received or issued.
   */
  daily: { date: string; producedMt: number; dispatchedMt: number; otherMt: number; stockMt: number }[];
}
