/**
 * ERP sync — the only code in this service that opens Oracle. Never run from a request:
 * from the CLI (`npm run sync:erp`, jobs/erp-sync.ts) or the optional in-service schedule
 * (jobs/scheduler.ts), which runs the same CLI as a child process.
 *
 * READ-ONLY by construction: thick-mode client (the ERP uses a password verifier the thin
 * driver cannot speak), `SET TRANSACTION READ ONLY`, SELECTs only, scoped to entity MP.
 * Raw rows are cached, not derived results — every KPI is computed in the app, so a change
 * of formula never needs a trip back to the ERP.
 *
 * HSM = Hot Strip Mill = division S1 (see cache.ts). Pulls, all from the ERP cut-over
 * (30 Nov 2025):
 *   erp-hsm.json             division census (proves the connection)
 *   erp-hsm-production.json  Production Log Sheet, one row per voucher with its KPI fields
 *   erp-hsm-commercial.json  production by item, sales with their order, sales orders
 *                            (latest amendment only), item and client names
 *
 * Every attempt writes `erp-hsm-sync.json` (ok or not); only a success rewrites the caches,
 * so a failed sync leaves the previous data in place and says so. The ERP is entered 1.5+
 * days after the production date, so a sync every few hours is plenty.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import oracledb from 'oracledb';
import { loadEnv, type Env } from '../../config/env';
import {
  HSM_MODE_CODES,
  type MillReceipt,
  ERP_ENTITIES, LOG_FIELDS, LSM_LOG_FIELDS, PM_DIVISIONS, RMD_LOG_FIELDS, RMD_MODE_CODES, RMD_STOCK_RULE, STOCK_DIVISIONS, STOCK_EXCLUDED_TCODES, cachePaths,
  type ErpPmCache, type PmMill,
  type LsmLogField, type LsmProductionCache, type LsmStockCache, type RmsProductionCache, type RmdLogField, type RmdProductionCache, type RmdStockCache,
  type ErpCache, type ErpCommercialCache, type ErpDivisionRow, type ErpProductionCache,
  type ErpProductionRow, type ErpSyncAttempt, type LogField,
} from './cache';

/** ERP cut-over: live entry starts here; earlier history is a bulk load. */
const FROM = '2025-11-30';
/** The finished-goods yard where strip is stocked (shared with LSM; strip items are the mill's own). */
const FG_GODOWN = 'FGYRDP';

/** Write via a temp file + rename, so a reader never sees half a file. */
function writeAtomic(file: string, data: unknown) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, file);
}

type Paths = ReturnType<typeof cachePaths>;

function record(p: Paths, t0: number, ok: boolean, message: string) {
  const attempt: ErpSyncAttempt = { attemptedAt: new Date().toISOString(), ok, message, durationMs: Date.now() - t0 };
  writeAtomic(p.attempt, attempt);
}

/** A failure whose message is safe to record in the cache as-is. */
class StatedError extends Error {}

const num = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null;

/** The strip items: every finished item S1 has produced since cut-over. */
const S1_ITEMS = `SELECT DISTINCT ITEM_CODE FROM MSPV7ERP1.PROD_TRAN
  WHERE ENTITY_CODE = 'MP' AND DIV_CODE = 'S1' AND QTYRECD > 0 AND ITEM_CODE LIKE 'F%'
    AND VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')`;

async function pull(env: Env, p: Paths, t0: number, log: (line: string) => void) {
  if (!env.erpDsn || !env.erpUser || !env.erpPassword) {
    throw new StatedError('ERP connection not configured');
  }
  oracledb.initOracleClient(env.erpOracleClientDir ? { libDir: env.erpOracleClientDir } : undefined);
  oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

  const conn = await oracledb.getConnection({ user: env.erpUser, password: env.erpPassword, connectString: env.erpDsn });
  conn.callTimeout = 120_000;
  const q = async <T>(sql: string, binds: oracledb.BindParameters = {}) =>
    ((await conn.execute<T>(sql, binds, { maxRows: 0 })).rows ?? []) as T[];

  let census: ErpCache;
  let production: ErpProductionCache;
  let commercial: ErpCommercialCache;
  try {
    await conn.execute('SET TRANSACTION READ ONLY');
    const syncedAt = new Date().toISOString();

    /* ---- census ---- */
    const clock = await q<{ NOW: string }>(`SELECT TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD"T"HH24:MI:SS.FF3TZH:TZM') AS "NOW" FROM DUAL`);
    const eBinds = Object.fromEntries(ERP_ENTITIES.map((e, i) => [`e${i}`, e]));
    const divs = await q<{ E: string; D: string; N: number }>(`
      SELECT entity_code AS "E", div_code AS "D", COUNT(*) AS "N" FROM MSPV7ERP1.ASSET_MAST
       WHERE entity_code IN (${ERP_ENTITIES.map((_, i) => `:e${i}`).join(', ')})
       GROUP BY entity_code, div_code ORDER BY entity_code, div_code`, eBinds);
    census = {
      syncedAt, serverTime: clock[0]?.NOW ?? '', source: 'MSPV7ERP1.ASSET_MAST (division census)',
      divisions: divs.map((r): ErpDivisionRow => ({ entity: r.E, division: r.D, assetRows: Number(r.N) })),
    };

    /* ---- Production Log Sheet: one row per voucher, its header KPI fields ---- */
    const pivot = LOG_FIELDS.map((f) =>
      `MAX(CASE WHEN b.ATTR_CODE = '${f}' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "${f}"`,
    ).join(',\n             ');
    const log = await q<Record<string, unknown>>(`
      SELECT TO_CHAR(h.VRDATE, 'YYYY-MM-DD') AS "D", h.VRNO AS "VRNO", MAX(h.TRAN_COLUMN_NAME1) AS "MODE",
             ${pivot}
        FROM MSPV7ERP1.ATTR_TRAN_DATA_HEAD h
        JOIN MSPV7ERP1.ATTR_TRAN_DATA_BODY b
          ON b.ENTITY_CODE = h.ENTITY_CODE AND b.TCODE = h.TCODE AND b.TNATURE = h.TNATURE
         AND b.SERIES = h.SERIES AND b.ACC_YEAR = h.ACC_YEAR AND b.VRNO = h.VRNO
       WHERE h.ENTITY_CODE = 'MP' AND h.DIV_CODE = 'S1' AND h.TNATURE = 'PRLOG' AND h.SERIES = 'L6P'
         AND h.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
       GROUP BY h.VRDATE, h.VRNO
       ORDER BY h.VRDATE, h.VRNO`, { fromDate: FROM });
    const rows: ErpProductionRow[] = log.map((r) => {
      const v = Object.fromEntries(LOG_FIELDS.map((f) => [f, num(r[f])])) as Record<LogField, number | null>;
      return { date: String(r.D), vrno: String(r.VRNO), mt: v.PRODUCTION_MT, v, mode: HSM_MODE_CODES[String(r.MODE) as keyof typeof HSM_MODE_CODES] ?? null };
    });
    production = { syncedAt, source: 'ATTR_TRAN_DATA_HEAD/BODY · MP/S1 · PRLOG/L6P', fromDate: FROM, rows,
      receipts: await pullReceipts(conn, 'S1', 'L6P', HSM_MODE_CODES) };

    /* ---- production by item (PROD_TRAN receipts) ---- */
    const lines = await q<{ D: string; ITEM: string; MT: number }>(`
      SELECT TO_CHAR(TRUNC(VRDATE), 'YYYY-MM-DD') AS "D", ITEM_CODE AS "ITEM", ROUND(SUM(QTYRECD), 3) AS "MT"
        FROM MSPV7ERP1.PROD_TRAN
       WHERE ENTITY_CODE = 'MP' AND DIV_CODE = 'S1' AND NVL(CANCELLED_FLAG, 'N') <> 'Y'
         AND VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD') AND NVL(QTYRECD, 0) > 0
       GROUP BY TRUNC(VRDATE), ITEM_CODE ORDER BY 1, 2`, { fromDate: FROM });

    /* ---- sales of strip items, with the order each line was billed against ---- */
    const sales = await q<{ D: string; VRNO: string; ITEM: string; MT: number; ORD: string | null; GODOWN: string | null }>(`
      SELECT TO_CHAR(t.VRDATE, 'YYYY-MM-DD') AS "D", t.VRNO AS "VRNO", t.ITEM_CODE AS "ITEM",
             t.QTYISSUED AS "MT", t.ORDER_VRNO AS "ORD", t.GODOWN_CODE AS "GODOWN"
        FROM MSPV7ERP1.ITEMTRAN_BODY t
       WHERE t.ENTITY_CODE = 'MP' AND t.TNATURE = 'SALE' AND t.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
         AND NVL(t.QTYISSUED, 0) > 0 AND t.ITEM_CODE IN (${S1_ITEMS})
       ORDER BY t.VRDATE, t.VRNO`, { fromDate: FROM });

    /* ---- sales orders for strip items: latest amendment of each line only ---- */
    const orders = await q<{
      VRNO: string; SLNO: number; D: string; CREATED: string | null; ACC: string; ITEM: string;
      QTY: number; EXEC: number | null; CANC: number | null; DUE: string | null; CXL: string | null;
    }>(`
      SELECT b.VRNO AS "VRNO", b.SLNO AS "SLNO", TO_CHAR(b.VRDATE, 'YYYY-MM-DD') AS "D",
             TO_CHAR(b.CREATEDDATE, 'YYYY-MM-DD"T"HH24:MI') AS "CREATED", h.ACC_CODE AS "ACC", b.ITEM_CODE AS "ITEM",
             b.QTYORDER AS "QTY", b.QTYEXECUTED AS "EXEC", b.QTYCANCELLED AS "CANC",
             TO_CHAR(b.DUEDATE, 'YYYY-MM-DD') AS "DUE", b.CANCELLED_FLAG AS "CXL"
        FROM MSPV7ERP1.ORDER_BODY b
        JOIN MSPV7ERP1.ORDER_HEAD h
          ON h.ENTITY_CODE = b.ENTITY_CODE AND h.TNATURE = b.TNATURE AND h.SERIES = b.SERIES
         AND h.VRNO = b.VRNO AND NVL(h.AMENDNO, 0) = NVL(b.AMENDNO, 0)
       WHERE b.ENTITY_CODE = 'MP' AND b.TNATURE = 'SORD' AND b.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
         AND b.ITEM_CODE IN (${S1_ITEMS})
         AND NVL(b.AMENDNO, 0) = (SELECT MAX(NVL(x.AMENDNO, 0)) FROM MSPV7ERP1.ORDER_BODY x
                                   WHERE x.ENTITY_CODE = b.ENTITY_CODE AND x.TNATURE = b.TNATURE
                                     AND x.SERIES = b.SERIES AND x.VRNO = b.VRNO AND x.SLNO = b.SLNO)
       ORDER BY b.VRDATE, b.VRNO, b.SLNO`, { fromDate: FROM });

    /* ---- finished-strip stock, by the plant's stock rule ---- */
    // Their stock-balance query (12 Oct 2026) for division S1: finished goods (ITEM_NATURE FG,
    // item not closed), every godown but STOR1P, without the excluded voucher types, from the
    // start of the ledger. Billets are SM (semi-finished) and stay out; so does the one billet
    // item filed as FG. The ledger carries the opening, so no ITEMOPBAL openings are added.
    const stockMoves = await q<{ D: string; ITEM: string; TN: string; RECD: number; ISS: number }>(`
      SELECT TO_CHAR(TRUNC(t.VRDATE), 'YYYY-MM-DD') AS "D", t.ITEM_CODE AS "ITEM", t.TNATURE AS "TN",
             SUM(NVL(t.QTYRECD, 0)) AS "RECD", SUM(NVL(t.QTYISSUED, 0)) AS "ISS"
        FROM MSPV7ERP1.ITEMTRAN_BODY t, MSPV7ERP1.ITEM_MAST m
       WHERE t.ITEM_CODE = m.ITEM_CODE AND m.ITEM_NATURE = 'FG' AND m.CLOSEDDATE IS NULL
         AND UPPER(m.ITEM_NAME) NOT LIKE '%BILLET%'
         AND t.ENTITY_CODE = 'MP' AND t.DIV_CODE = 'S1' AND t.GODOWN_CODE <> 'STOR1P'
         AND t.TCODE NOT IN (${STOCK_EXCLUDED_TCODES.map((c) => `'${c}'`).join(', ')})
       GROUP BY TRUNC(t.VRDATE), t.ITEM_CODE, t.TNATURE
      HAVING SUM(NVL(t.QTYRECD, 0)) <> 0 OR SUM(NVL(t.QTYISSUED, 0)) <> 0
       ORDER BY 1, 2, 3`);
    const openings: { Y: string; ITEM: string; QTY: number }[] = [];

    /* ---- names ---- */
    const itemCodes = [...new Set([...lines.map((r) => r.ITEM), ...sales.map((r) => r.ITEM), ...orders.map((r) => r.ITEM), ...stockMoves.map((r) => r.ITEM), ...openings.map((r) => r.ITEM)])];
    const items: Record<string, string> = {};
    for (let i = 0; i < itemCodes.length; i += 500) {
      const chunk = itemCodes.slice(i, i + 500);
      const b = Object.fromEntries(chunk.map((c, j) => [`c${j}`, c]));
      for (const r of await q<{ C: string; N: string }>(
        `SELECT ITEM_CODE AS "C", ITEM_NAME AS "N" FROM MSPV7ERP1.ITEM_MAST WHERE ITEM_CODE IN (${chunk.map((_, j) => `:c${j}`).join(', ')})`, b,
      )) items[r.C] = r.N;
    }
    const accCodes = [...new Set(orders.map((r) => r.ACC))];
    const clients: Record<string, string> = {};
    if (accCodes.length) {
      const b = Object.fromEntries(accCodes.map((c, j) => [`a${j}`, c]));
      for (const r of await q<{ C: string; N: string }>(
        `SELECT ACC_CODE AS "C", MAX(ACC_NAME) AS "N" FROM MSPV7ERP1.ACC_MAST WHERE ACC_CODE IN (${accCodes.map((_, j) => `:a${j}`).join(', ')}) GROUP BY ACC_CODE`, b,
      )) clients[r.C] = r.N;
    }

    commercial = {
      syncedAt, fromDate: FROM,
      source: 'PROD_TRAN (S1 receipts) · ITEMTRAN_BODY (SALE) · ORDER_HEAD/BODY (SORD, latest amendment)',
      items, clients,
      prodLines: lines.map((r) => ({ date: r.D, item: r.ITEM, mt: Number(r.MT) })),
      sales: sales.map((r) => ({ date: r.D, vrno: r.VRNO, item: r.ITEM, mt: Number(r.MT), order: r.ORD ?? null, godown: r.GODOWN ?? null })),
      orders: orders
        .filter((r) => (r.CXL ?? 'N') !== 'Y')
        .map((r) => ({
          orderNo: r.VRNO, line: Number(r.SLNO), date: r.D, created: r.CREATED, client: r.ACC, item: r.ITEM,
          qty: Number(r.QTY), executed: num(r.EXEC) ?? 0, cancelled: num(r.CANC) ?? 0, due: r.DUE,
        })),
      stock: {
        godown: 'all but STOR1P',
        moves: stockMoves.map((r) => ({ date: r.D, item: r.ITEM, type: r.TN, inMt: Number(r.RECD), outMt: Number(r.ISS) })),
        openings: openings.map((r) => ({ year: r.Y, item: r.ITEM, mt: Number(r.QTY) })),
      },
    };
  } finally {
    await conn.close();
  }

  writeAtomic(p.cache, census);
  writeAtomic(p.production, production);
  writeAtomic(p.commercial, commercial);
  // RMD on its own connection and its own failure: a problem there never blocks HSM's caches.
  await pullRmd(env, p, log);
  const last = production.rows.at(-1)?.date ?? 'none';
  record(p, t0, true, `Synced ${production.rows.length} log-sheet entries, ${commercial.sales.length} sale lines, ${commercial.orders.length} order lines`);
  log(`ERP sync ok in ${Date.now() - t0} ms · server time ${census.serverTime}`);
  log(`  HSM log sheet: ${production.rows.length} entries, ${production.fromDate} → ${last}`);
  log(`  production by item: ${commercial.prodLines.length} rows · sales: ${commercial.sales.length} lines · orders: ${commercial.orders.length} lines`);
  log(`  names: ${Object.keys(commercial.items).length} items, ${Object.keys(commercial.clients).length} clients`);
  log(`  stock: ${commercial.stock?.moves.length ?? 0} movement rows · openings for years ${[...new Set((commercial.stock?.openings ?? []).map((o) => o.year))].join(', ') || 'none'}`);
}

/**
 * A division's finished items received from its production, per date and item, with the rolling of the log-sheet
 * entry whose REF_VRNO is the receipt's voucher (`modes`; none for a mill without one) — what was rolled each day
 * (the user, 25 Nov 2026). Read only.
 */
async function pullReceipts(
  conn: oracledb.Connection, div: string, series: string, modes: Record<string, 'online' | 'offline'> | null,
): Promise<MillReceipt[]> {
  const rows = ((await conn.execute<Record<string, unknown>>(`
    SELECT TO_CHAR(TRUNC(p.VRDATE), 'YYYY-MM-DD') AS "D", p.ITEM_CODE AS "ITEM", MAX(i.ITEM_NAME) AS "NAME",
           ROUND(SUM(p.QTYRECD), 3) AS "MT", MAX(h.TRAN_COLUMN_NAME1) AS "MODE"
      FROM MSPV7ERP1.PROD_TRAN p
      LEFT JOIN MSPV7ERP1.ITEM_MAST i ON i.ITEM_CODE = p.ITEM_CODE
      LEFT JOIN MSPV7ERP1.ATTR_TRAN_DATA_HEAD h ON h.REF_VRNO = p.VRNO AND h.ENTITY_CODE = 'MP' AND h.TNATURE = 'PRLOG' AND h.SERIES = :series
     WHERE p.ENTITY_CODE = 'MP' AND p.DIV_CODE = :div AND NVL(p.CANCELLED_FLAG, 'N') <> 'Y'
       AND p.ITEM_CODE LIKE 'F%' AND NVL(p.QTYRECD, 0) > 0 AND p.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
     GROUP BY TRUNC(p.VRDATE), p.VRNO, p.ITEM_CODE ORDER BY 1, 2`, { div, series, fromDate: FROM }, { maxRows: 0 })).rows ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({
    date: String(r.D), item: String(r.ITEM), name: String(r.NAME ?? r.ITEM), mt: Number(r.MT),
    ...(modes ? { mode: modes[String(r.MODE)] ?? null } : {}),
  }));
}

/**
 * RMD Production Log Sheet, as the plant specified: ATTR_TRAN_DATA_BODY where USER_CODE =
 * 'FA-SKJ', one row per entry (VRDATE, VRNO) with its RMD_LOG_FIELDS values (ATTR_VALUE), and
 * Online / Offline from its head's TRAN_COLUMN_NAME1 (RMD_MODE_CODES).
 * A failure is logged and the previous RMD cache stays in place.
 */
async function pullRmd(env: Env, p: Paths, log: (line: string) => void) {
  let conn: oracledb.Connection | null = null;
  try {
    conn = await oracledb.getConnection({ user: env.erpUser!, password: env.erpPassword!, connectString: env.erpDsn! });
    conn.callTimeout = 120_000;
    await conn.execute('SET TRANSACTION READ ONLY');
    const pivot = RMD_LOG_FIELDS.map((f) =>
      `MAX(CASE WHEN b.ATTR_CODE = '${f}' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "${f}"`,
    ).join(',\n             ');
    const rows = ((await conn.execute<Record<string, unknown>>(`
      SELECT TO_CHAR(b.VRDATE, 'YYYY-MM-DD') AS "D", b.VRNO AS "VRNO", MAX(h.TRAN_COLUMN_NAME1) AS "MODE",
             ${pivot}
        FROM MSPV7ERP1.ATTR_TRAN_DATA_BODY b
        LEFT JOIN MSPV7ERP1.ATTR_TRAN_DATA_HEAD h
          ON h.ENTITY_CODE = b.ENTITY_CODE AND h.TCODE = b.TCODE AND h.TNATURE = b.TNATURE
         AND h.SERIES = b.SERIES AND h.ACC_YEAR = b.ACC_YEAR AND h.VRNO = b.VRNO
       WHERE b.USER_CODE = 'FA-SKJ'
         AND b.ATTR_CODE IN (${RMD_LOG_FIELDS.map((f) => `'${f}'`).join(', ')})
         AND b.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
       GROUP BY b.VRDATE, b.VRNO
       ORDER BY b.VRDATE, b.VRNO`, { fromDate: FROM }, { maxRows: 0 })).rows ?? []) as Record<string, unknown>[];
    const cache: RmdProductionCache = {
      syncedAt: new Date().toISOString(),
      source: "ATTR_TRAN_DATA_BODY · USER_CODE = 'FA-SKJ' · Online / Offline: ATTR_TRAN_DATA_HEAD.TRAN_COLUMN_NAME1",
      fromDate: FROM,
      rows: rows.map((r) => ({
        date: String(r.D), vrno: String(r.VRNO),
        mode: RMD_MODE_CODES[String(r.MODE) as keyof typeof RMD_MODE_CODES] ?? null,
        v: Object.fromEntries(RMD_LOG_FIELDS.map((f) => [f, num(r[f])])) as Record<RmdLogField, number | null>,
      })),
    };
    cache.receipts = await pullReceipts(conn, 'RM', 'L4P', RMD_MODE_CODES);
    writeAtomic(p.rmdProduction, cache);
    const online = cache.rows.filter((r) => r.mode === 'online').length;
    const offline = cache.rows.filter((r) => r.mode === 'offline').length;
    log(`  RMD log sheet: ${cache.rows.length} entries (${online} online, ${offline} offline), ${FROM} → ${cache.rows.at(-1)?.date ?? 'none'}`);
  } catch (err) {
    log(`  RMD log sheet not synced: ${(err as Error).message}`);
  } finally {
    await conn?.close();
  }
  await pullRmdStock(env, p, log);
  await pullLsm(env, p, log);
  await pullDivisionStock(env, p.lsmStock, 'LS', 'LSM', log);
  await pullDivisionStock(env, p.rmsStock, 'RS', 'RMS', log);
  await pullRmsLog(env, p, log);
  await pullPm(env, p, log);
}

/**
 * RMS Production Log Sheet — HSM's sheet with RMS's division: ATTR_TRAN_DATA_HEAD + BODY,
 * ENTITY_CODE = 'MP', TNATURE = 'PRLOG', DIV_CODE = 'RS', SERIES = 'L5P'; one row per entry
 * with PRODUCTION_MT, PRODUCTION_PCS, INPUT_PCS (billets in) and INPUT_MT1 + INPUT_MT2 (billet
 * input, MT — each entry fills one of the two; the user, 16 Oct 2026) and the losses that make up
 * billet input − production: BURNING_LOSS_MT1/2, ENDCUT_MT1/2, MISROLL_MT1/2, COLD_MT, REJECT_MT1/2
 * (the user, 16 Oct 2026; they add up to it on every October 2026 entry), and NET_RUNNING_HRS —
 * the ERP run hours (RMS asset health sheet: Run Hours ← ERP; the user, 26 Oct 2026). Its own failure.
 */
/**
 * RMS codes pulled as their own columns: the losses, and prime (PRIME_MT1 / PRIME_MT2, one filled per entry — the user,
 * 25 Nov 2026: PRODUCTION_MT is the actual production, prime + defective cut + rolling defect).
 */
const RMS_LOSS_CODES = ['BURNING_LOSS_MT1', 'BURNING_LOSS_MT2', 'ENDCUT_MT1', 'ENDCUT_MT2', 'MISROLL_MT1', 'MISROLL_MT2', 'COLD_MT', 'REJECT_MT1', 'REJECT_MT2', 'PRIME_MT1', 'PRIME_MT2',
  'DEFECTIVE_CUTMT1', 'DEFECTIVE_CUTMT2', 'ROLLING_DEFECT_MT1', 'ROLLING_DEFECT_MT2',
  // On-line rolling % (Management Dash All.xlsx, RMS, rows 43–44 — the user, 25 Nov 2026); the ERP spells casting PERCENATGE.
  'ROLLING_PERCENTAGE_DELIVERY', 'ROLLING_PERCENATGE_CASTING',
  // What the plant's casting sheet works the rolling % from (the user, 26 Nov 2026): cast and delivery quantities; and
  // INPUT_MT, where 4 of 423 entries put the billet input instead of INPUT_MT1 / INPUT_MT2 (never both).
  'TOTAL_CAST_QTY', 'DELIVERY_QTY', 'INPUT_MT'] as const;
type RmsLossCode = (typeof RMS_LOSS_CODES)[number];

/** Σ of the codes filled (to the gram); null when none is. */
function sumOfCodes(r: Record<string, unknown>, codes: string[]): number | null {
  const v = codes.map((c) => num(r[c])).filter((x): x is number => x !== null);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) * 1000) / 1000 : null;
}

async function pullRmsLog(env: Env, p: Paths, log: (line: string) => void) {
  let conn: oracledb.Connection | null = null;
  try {
    conn = await oracledb.getConnection({ user: env.erpUser!, password: env.erpPassword!, connectString: env.erpDsn! });
    conn.callTimeout = 120_000;
    await conn.execute('SET TRANSACTION READ ONLY');
    const rows = ((await conn.execute<{ D: string; VRNO: string; MT: number | null; PCS: number | null; IN_PCS: number | null; INPUT_MT1: number | null; INPUT_MT2: number | null; RUN_H: number | null } & Record<RmsLossCode, number | null>>(`
      SELECT TO_CHAR(h.VRDATE, 'YYYY-MM-DD') AS "D", h.VRNO AS "VRNO",
             ${RMS_LOSS_CODES.map((c) => `MAX(CASE WHEN b.ATTR_CODE = '${c}' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "${c}"`).join(',\n             ')},
             MAX(CASE WHEN b.ATTR_CODE = 'PRODUCTION_MT' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "MT",
             MAX(CASE WHEN b.ATTR_CODE = 'PRODUCTION_PCS' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "PCS",
             MAX(CASE WHEN b.ATTR_CODE = 'INPUT_PCS' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "IN_PCS",
             MAX(CASE WHEN b.ATTR_CODE = 'INPUT_MT1' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "INPUT_MT1",
             MAX(CASE WHEN b.ATTR_CODE = 'INPUT_MT2' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "INPUT_MT2",
             MAX(CASE WHEN b.ATTR_CODE = 'NET_RUNNING_HRS' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "RUN_H"
        FROM MSPV7ERP1.ATTR_TRAN_DATA_HEAD h
        JOIN MSPV7ERP1.ATTR_TRAN_DATA_BODY b ON b.VRNO = h.VRNO AND b.ENTITY_CODE = h.ENTITY_CODE
       WHERE h.ENTITY_CODE = 'MP' AND h.TNATURE = 'PRLOG' AND h.DIV_CODE = 'RS' AND h.SERIES = 'L5P'
         AND b.ATTR_CODE IN ('PRODUCTION_MT', 'PRODUCTION_PCS', 'INPUT_PCS', 'INPUT_MT1', 'INPUT_MT2', 'NET_RUNNING_HRS', ${RMS_LOSS_CODES.map((c) => `'${c}'`).join(', ')})
         AND h.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
       GROUP BY h.VRDATE, h.VRNO
       ORDER BY h.VRDATE, h.VRNO`, { fromDate: FROM }, { maxRows: 0 })).rows ?? []);
    const cache: RmsProductionCache = {
      syncedAt: new Date().toISOString(),
      source: "ATTR_TRAN_DATA_HEAD/BODY · DIV_CODE = 'RS' · SERIES = 'L5P' · PRLOG",
      fromDate: FROM,
      rows: rows.map((r) => {
        return {
          date: String(r.D), vrno: String(r.VRNO), productionMt: num(r.MT), productionPcs: num(r.PCS), inputPcs: num(r.IN_PCS),
          inputMt: sumOfCodes(r, ['INPUT_MT1', 'INPUT_MT2']) ?? sumOfCodes(r, ['INPUT_MT']),
          castMt: num(r.TOTAL_CAST_QTY),
          deliveryMt: num(r.DELIVERY_QTY),
          burningLossMt: sumOfCodes(r, ['BURNING_LOSS_MT1', 'BURNING_LOSS_MT2']),
          endCutMt: sumOfCodes(r, ['ENDCUT_MT1', 'ENDCUT_MT2']),
          missRollMt: sumOfCodes(r, ['MISROLL_MT1', 'MISROLL_MT2']),
          coldMt: sumOfCodes(r, ['COLD_MT']),
          rejectMt: sumOfCodes(r, ['REJECT_MT1', 'REJECT_MT2']),
          primeMt: sumOfCodes(r, ['PRIME_MT1', 'PRIME_MT2']),
          defectiveMt: sumOfCodes(r, ['DEFECTIVE_CUTMT1', 'DEFECTIVE_CUTMT2', 'ROLLING_DEFECT_MT1', 'ROLLING_DEFECT_MT2']),
          rollingInDeliveryPct: num(r.ROLLING_PERCENTAGE_DELIVERY),
          rollingInCastingPct: num(r.ROLLING_PERCENATGE_CASTING),
          runningHrs: num(r.RUN_H),
        };
      }),
    };
    cache.receipts = await pullReceipts(conn, 'RS', 'L5P', null);
    writeAtomic(p.rmsProduction, cache);
    log(`  RMS log sheet: ${cache.rows.length} entries, ${FROM} → ${cache.rows.at(-1)?.date ?? 'none'}`);
  } catch (err) {
    log(`  RMS log sheet not synced: ${(err as Error).message}`);
  } finally {
    await conn?.close();
  }
}

/**
 * ERP PM for the four mills (the plant's tables, 28 Oct 2026), equipment by its division
 * (PM_DIVISIONS), entity MP:
 *   equipment   EQPT_ID_MAST, a count per mill;
 *   PM schedule EQPT_PM_TRAN, TNATURE = 'PMREM': one reminder per scheduled occurrence, due on
 *               FROM_DATE, done when ACTION_VRNO links it to its done action, on ACTION_VRDATE.
 *               A reminder closed by a test action (remarked "test") is not done. Per mill and
 *               due date: due, done, done by the due date, done within 7 days of it (RMD's rule);
 *   breakdowns  EQPT_PM_LOG, TNATURE = 'BKDN': FROM_DATE → TO_DATE, REMARKS, CLOSED_STATUS;
 *   work orders EQPT_PM_TRAN, TNATURE = 'WOPM', one per voucher: closed (PLAN_CLOSED_STATUS) or
 *               cancelled (CANCELLEDDATE).
 * Written as one file per mill, erp-pm-<mill>.json. Its own failure: the previous PM files stay in place.
 */
async function pullPm(env: Env, p: Paths, log: (line: string) => void) {
  let conn: oracledb.Connection | null = null;
  const mills = Object.entries(PM_DIVISIONS) as [PmMill, string][];
  const divs = mills.map(([, d]) => `'${d}'`).join(', ');
  try {
    conn = await oracledb.getConnection({ user: env.erpUser!, password: env.erpPassword!, connectString: env.erpDsn! });
    conn.callTimeout = 300_000;
    await conn.execute('SET TRANSACTION READ ONLY');
    const q = async <T>(sql: string) => ((await conn!.execute<T>(sql, {}, { maxRows: 0 })).rows ?? []) as T[];
    const equipment = await q<{ DIV: string; N: number }>(`
      SELECT DIV_CODE AS "DIV", COUNT(*) AS "N" FROM MSPV7ERP1.EQPT_ID_MAST
       WHERE ENTITY_CODE = 'MP' AND DIV_CODE IN (${divs}) GROUP BY DIV_CODE`);
    const done = `t.ACTION_VRNO IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM MSPV7ERP1.EQPT_PM_TRAN a
           WHERE a.ENTITY_CODE = t.ENTITY_CODE AND a.TNATURE = 'WDON' AND a.VRNO = t.ACTION_VRNO
             AND (LOWER(TRIM(a.REMARK)) = 'test' OR LOWER(TRIM(a.PLAN_CLOSE_REMARK)) = 'test'))`;
    const days = await q<{ DIV: string; D: string; N: number; DONE: number; ON_TIME: number; IN_7: number }>(`
      SELECT m.DIV_CODE AS "DIV", TO_CHAR(t.FROM_DATE, 'YYYY-MM-DD') AS "D", COUNT(*) AS "N",
             SUM(CASE WHEN ${done} THEN 1 ELSE 0 END) AS "DONE",
             SUM(CASE WHEN TRUNC(t.ACTION_VRDATE) <= TRUNC(t.FROM_DATE) AND ${done} THEN 1 ELSE 0 END) AS "ON_TIME",
             SUM(CASE WHEN TRUNC(t.ACTION_VRDATE) <= TRUNC(t.FROM_DATE) + 7 AND ${done} THEN 1 ELSE 0 END) AS "IN_7"
        FROM MSPV7ERP1.EQPT_PM_TRAN t
        JOIN MSPV7ERP1.EQPT_ID_MAST m ON m.ENTITY_CODE = t.ENTITY_CODE AND m.EQPT_ID = t.EQPT_ID
       WHERE t.ENTITY_CODE = 'MP' AND t.TNATURE = 'PMREM' AND t.CANCELLEDDATE IS NULL AND m.DIV_CODE IN (${divs})
       GROUP BY m.DIV_CODE, TO_CHAR(t.FROM_DATE, 'YYYY-MM-DD')
       ORDER BY 1, 2`);
    const breakdowns = await q<{ DIV: string; VRNO: string; NAME: string; F: string; T: string; H: number | null; R: string | null; CS: string | null }>(`
      SELECT m.DIV_CODE AS "DIV", l.VRNO AS "VRNO", m.EQPT_ID_NAME AS "NAME",
             TO_CHAR(l.FROM_DATE, 'YYYY-MM-DD"T"HH24:MI') AS "F", TO_CHAR(l.TO_DATE, 'YYYY-MM-DD"T"HH24:MI') AS "T",
             ROUND((l.TO_DATE - l.FROM_DATE) * 24, 3) AS "H", l.REMARKS AS "R", l.CLOSED_STATUS AS "CS"
        FROM MSPV7ERP1.EQPT_PM_LOG l
        JOIN MSPV7ERP1.EQPT_ID_MAST m ON m.ENTITY_CODE = l.ENTITY_CODE AND m.EQPT_ID = l.EQPT_ID
       WHERE l.ENTITY_CODE = 'MP' AND l.TNATURE = 'BKDN' AND m.DIV_CODE IN (${divs})
       ORDER BY l.FROM_DATE`);
    const orders = await q<{ DIV: string; VRNO: string; D: string; NAME: string; CLOSED: number; CANC: number }>(`
      SELECT m.DIV_CODE AS "DIV", t.VRNO AS "VRNO", TO_CHAR(t.VRDATE, 'YYYY-MM-DD') AS "D", m.EQPT_ID_NAME AS "NAME",
             MAX(CASE WHEN t.PLAN_CLOSED_STATUS IS NOT NULL THEN 1 ELSE 0 END) AS "CLOSED",
             MAX(CASE WHEN t.CANCELLEDDATE IS NOT NULL THEN 1 ELSE 0 END) AS "CANC"
        FROM MSPV7ERP1.EQPT_PM_TRAN t
        JOIN MSPV7ERP1.EQPT_ID_MAST m ON m.ENTITY_CODE = t.ENTITY_CODE AND m.EQPT_ID = t.EQPT_ID
       WHERE t.ENTITY_CODE = 'MP' AND t.TNATURE = 'WOPM' AND m.DIV_CODE IN (${divs})
       GROUP BY m.DIV_CODE, t.VRNO, t.VRDATE, m.EQPT_ID_NAME
       ORDER BY 3`);
    // One file per mill (the user, 25 Nov 2026), written together from the same pull.
    const syncedAt = new Date().toISOString();
    const source = 'MSPV7ERP1 · EQPT_ID_MAST, EQPT_PM_TRAN (PMREM, WOPM), EQPT_PM_LOG (BKDN) · entity MP';
    const caches = mills.map(([m, d]): ErpPmCache => ({
      mill: m, syncedAt, source,
      equipment: Number(equipment.find((r) => r.DIV === d)?.N ?? 0),
      days: days.filter((r) => r.DIV === d)
        .map((r) => ({ date: String(r.D), due: Number(r.N), done: Number(r.DONE), doneOnTime: Number(r.ON_TIME), doneWithin7Days: Number(r.IN_7) })),
      breakdowns: breakdowns.filter((r) => r.DIV === d).map((r) => ({
        vrno: String(r.VRNO), equipment: String(r.NAME ?? '').trim(), from: String(r.F), to: String(r.T),
        hours: num(r.H), remark: r.R === null ? null : String(r.R).trim(), closed: r.CS !== null,
      })),
      workOrders: orders.filter((r) => r.DIV === d).map((r) => ({
        vrno: String(r.VRNO), date: String(r.D), equipment: String(r.NAME ?? '').trim(),
        closed: Number(r.CLOSED) === 1, cancelled: Number(r.CANC) === 1,
      })),
    }));
    for (const c of caches) writeAtomic(p.pm[c.mill], c);
    const total = (k: 'days' | 'breakdowns' | 'workOrders') => caches.reduce((a, c) => a + c[k].length, 0);
    log(`  ERP PM: equipment ${caches.map((c) => `${c.mill} ${c.equipment}`).join(', ')} · ${total('days')} due dates · ${total('breakdowns')} breakdowns · ${total('workOrders')} work orders`);
  } catch (err) {
    log(`  ERP PM not synced: ${(err as Error).message}`);
  } finally {
    await conn?.close();
  }
}

/**
 * A division's finished stock by the plant's stock rule — the ERP's Stock Sheet Engine for the
 * division, item for item (checked for LS, 13 Oct 2026): ITEMTRAN_BODY, FG and SM items not
 * closed (billets left out), every godown but STOR1P, without the excluded voucher types; netted
 * per item per date. LSM = division LS, RMS = RS. Its own failure.
 */
async function pullDivisionStock(env: Env, file: string, div: 'LS' | 'RS', mill: string, log: (line: string) => void) {
  let conn: oracledb.Connection | null = null;
  try {
    conn = await oracledb.getConnection({ user: env.erpUser!, password: env.erpPassword!, connectString: env.erpDsn! });
    conn.callTimeout = 120_000;
    await conn.execute('SET TRANSACTION READ ONLY');
    const rows = ((await conn.execute<{ D: string; ITEM: string; NAME: string; NET: number }>(`
      SELECT TO_CHAR(TRUNC(t.VRDATE), 'YYYY-MM-DD') AS "D", t.ITEM_CODE AS "ITEM", MAX(m.ITEM_NAME) AS "NAME",
             SUM(NVL(t.QTYRECD, 0)) - SUM(NVL(t.QTYISSUED, 0)) AS "NET"
        FROM MSPV7ERP1.ITEMTRAN_BODY t, MSPV7ERP1.ITEM_MAST m
       WHERE t.ITEM_CODE = m.ITEM_CODE AND m.ITEM_NATURE IN ('FG', 'SM') AND m.CLOSEDDATE IS NULL
         AND UPPER(m.ITEM_NAME) NOT LIKE '%BILLET%'
         AND t.ENTITY_CODE = 'MP' AND t.DIV_CODE = :div AND t.GODOWN_CODE <> 'STOR1P'
         AND t.TCODE NOT IN (${STOCK_EXCLUDED_TCODES.map((c) => `'${c}'`).join(', ')})
       GROUP BY TRUNC(t.VRDATE), t.ITEM_CODE
       ORDER BY 1, 2`, { div }, { maxRows: 0 })).rows ?? []);
    const cache: LsmStockCache = {
      syncedAt: new Date().toISOString(),
      source: `ITEMTRAN_BODY · DIV_CODE = '${div}' · the plant's stock rule`,
      moves: rows.filter((r) => Number(r.NET) !== 0).map((r) => ({ date: String(r.D), item: String(r.ITEM), netMt: Number(r.NET) })),
      items: Object.fromEntries(rows.map((r) => [String(r.ITEM), String(r.NAME)])),
    };
    writeAtomic(file, cache);
    log(`  ${mill} stock: ${cache.moves.length} item-days, ${Object.keys(cache.items).length} items`);
  } catch (err) {
    log(`  ${mill} stock not synced: ${(err as Error).message}`);
  } finally {
    await conn?.close();
  }
}

/**
 * LSM Production Log Sheet, as the plant specified: ATTR_TRAN_DATA_BODY where USER_CODE =
 * 'FA-LP-P', one row per entry with its LSM_LOG_FIELDS values. Its own failure.
 */
async function pullLsm(env: Env, p: Paths, log: (line: string) => void) {
  let conn: oracledb.Connection | null = null;
  try {
    conn = await oracledb.getConnection({ user: env.erpUser!, password: env.erpPassword!, connectString: env.erpDsn! });
    conn.callTimeout = 120_000;
    await conn.execute('SET TRANSACTION READ ONLY');
    const pivot = LSM_LOG_FIELDS.map((f) =>
      `MAX(CASE WHEN b.ATTR_CODE = '${f}' THEN TO_NUMBER(b.ATTR_VALUE DEFAULT NULL ON CONVERSION ERROR) END) AS "${f}"`,
    ).join(',\n             ');
    const rows = ((await conn.execute<Record<string, unknown>>(`
      SELECT TO_CHAR(b.VRDATE, 'YYYY-MM-DD') AS "D", b.VRNO AS "VRNO",
             ${pivot}
        FROM MSPV7ERP1.ATTR_TRAN_DATA_BODY b
       WHERE b.USER_CODE = 'FA-LP-P'
         AND b.ATTR_CODE IN (${LSM_LOG_FIELDS.map((f) => `'${f}'`).join(', ')})
         AND b.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
       GROUP BY b.VRDATE, b.VRNO
       ORDER BY b.VRDATE, b.VRNO`, { fromDate: FROM }, { maxRows: 0 })).rows ?? []) as Record<string, unknown>[];
    const cache: LsmProductionCache = {
      syncedAt: new Date().toISOString(),
      source: "ATTR_TRAN_DATA_BODY · USER_CODE = 'FA-LP-P'",
      fromDate: FROM,
      rows: rows.map((r) => ({
        date: String(r.D), vrno: String(r.VRNO),
        v: Object.fromEntries(LSM_LOG_FIELDS.map((f) => [f, num(r[f])])) as Record<LsmLogField, number | null>,
      })),
    };
    /* ---- the section(s) rolled each day: finished items received from LSM's production ---- */
    const receipts = ((await conn.execute<Record<string, unknown>>(`
      SELECT TO_CHAR(TRUNC(p.VRDATE), 'YYYY-MM-DD') AS "D", p.ITEM_CODE AS "ITEM", MAX(i.ITEM_NAME) AS "NAME", ROUND(SUM(p.QTYRECD), 3) AS "MT"
        FROM MSPV7ERP1.PROD_TRAN p LEFT JOIN MSPV7ERP1.ITEM_MAST i ON i.ITEM_CODE = p.ITEM_CODE
       WHERE p.ENTITY_CODE = 'MP' AND p.DIV_CODE = 'LS' AND NVL(p.CANCELLED_FLAG, 'N') <> 'Y'
         AND p.ITEM_CODE LIKE 'F%' AND NVL(p.QTYRECD, 0) > 0 AND p.VRDATE >= TO_DATE(:fromDate, 'YYYY-MM-DD')
       GROUP BY TRUNC(p.VRDATE), p.ITEM_CODE ORDER BY 1, 2`, { fromDate: FROM }, { maxRows: 0 })).rows ?? []) as Record<string, unknown>[];
    cache.receipts = receipts.map((r) => ({ date: String(r.D), item: String(r.ITEM), name: String(r.NAME ?? r.ITEM), mt: Number(r.MT) }));
    writeAtomic(p.lsmProduction, cache);
    log(`  LSM log sheet: ${cache.rows.length} entries, ${FROM} → ${cache.rows.at(-1)?.date ?? 'none'}; ${cache.receipts?.length ?? 0} finished receipts`);
  } catch (err) {
    log(`  LSM log sheet not synced: ${(err as Error).message}`);
  } finally {
    await conn?.close();
  }
}

/**
 * RMD finished stock: every RMD item (ERP item schedule F0114 — RMD_STOCK_RULE) in godown FGYRDP, by the plant's stock rule
 * (their stock-balance query): ITEMTRAN_BODY in their divisions, without the excluded voucher
 * types, every entry since the ledger starts — netted per item per date. Stock at the end of
 * a date = Σ net up to it. Its own failure.
 */
async function pullRmdStock(env: Env, p: Paths, log: (line: string) => void) {
  let conn: oracledb.Connection | null = null;
  try {
    conn = await oracledb.getConnection({ user: env.erpUser!, password: env.erpPassword!, connectString: env.erpDsn! });
    conn.callTimeout = 120_000;
    await conn.execute('SET TRANSACTION READ ONLY');
    const sch = `${RMD_STOCK_RULE.itemSchPrefix}%`;
    const items = ((await conn.execute<{ CODE: string; NAME: string }>(`
      SELECT m.ITEM_CODE AS "CODE", m.ITEM_NAME AS "NAME" FROM MSPV7ERP1.ITEM_MAST m WHERE m.ITEM_SCH LIKE :sch ORDER BY 1`,
      { sch }, { maxRows: 0 })).rows ?? []);
    const rows = ((await conn.execute<{ D: string; ITEM: string; NET: number }>(`
      SELECT TO_CHAR(TRUNC(t.VRDATE), 'YYYY-MM-DD') AS "D", t.ITEM_CODE AS "ITEM",
             SUM(NVL(t.QTYRECD, 0)) - SUM(NVL(t.QTYISSUED, 0)) AS "NET"
        FROM MSPV7ERP1.ITEMTRAN_BODY t JOIN MSPV7ERP1.ITEM_MAST m ON m.ITEM_CODE = t.ITEM_CODE
       WHERE t.ENTITY_CODE = 'MP' AND t.GODOWN_CODE = :godown AND m.ITEM_SCH LIKE :sch
         AND t.DIV_CODE IN (${STOCK_DIVISIONS.map((d) => `'${d}'`).join(', ')})
         AND t.TCODE NOT IN (${STOCK_EXCLUDED_TCODES.map((c) => `'${c}'`).join(', ')})
       GROUP BY TRUNC(t.VRDATE), t.ITEM_CODE
       ORDER BY 1, 2`, { godown: RMD_STOCK_RULE.godown, sch }, { maxRows: 0 })).rows ?? []);
    const cache: RmdStockCache = {
      syncedAt: new Date().toISOString(),
      source: `ITEMTRAN_BODY · GODOWN_CODE = '${RMD_STOCK_RULE.godown}' · ITEM_MAST.ITEM_SCH LIKE '${sch}' · the plant's stock rule`,
      godown: RMD_STOCK_RULE.godown,
      items: items.map((i) => ({ code: String(i.CODE), name: String(i.NAME).trim() })),
      moves: rows.filter((r) => Number(r.NET) !== 0).map((r) => ({ date: String(r.D), item: String(r.ITEM), netMt: Number(r.NET) })),
    };
    writeAtomic(p.rmdStock, cache);
    log(`  RMD stock: ${cache.items.length} items, ${cache.moves.length} item-days, ${cache.moves[0]?.date ?? 'none'} → ${cache.moves.at(-1)?.date ?? 'none'}`);
  } catch (err) {
    log(`  RMD stock not synced: ${(err as Error).message}`);
  } finally {
    await conn?.close();
  }
}

export interface ErpSyncResult { ok: boolean; message: string; durationMs: number }

/**
 * One sync: pull, write the caches atomically, record the attempt. Never throws — a failure
 * is recorded (previous caches stay in place) and returned.
 */
export async function runErpSync(env: Env = loadEnv(), log: (line: string) => void = console.log): Promise<ErpSyncResult> {
  const t0 = Date.now();
  const p = cachePaths(env);
  mkdirSync(p.dir, { recursive: true });
  try {
    await pull(env, p, t0, log);
    return { ok: true, message: 'ERP synced', durationMs: Date.now() - t0 };
  } catch (err) {
    // Oracle error text can name hosts and services — keep it in the log, not the cache.
    const message = err instanceof StatedError ? err.message : 'ERP sync failed';
    record(p, t0, false, message);
    log(`ERP sync failed: ${(err as Error).message}`);
    return { ok: false, message, durationMs: Date.now() - t0 };
  }
}
