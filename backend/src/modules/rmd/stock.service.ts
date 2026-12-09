/**
 * RMD finished stock by size: every RMD item (ERP item schedule F0114, RMD_STOCK_RULE) in godown FGYRDP, from
 * the ERP item ledger — stock at the end of a date is every movement up to it, from the
 * 2023 opening. All of it is free stock (no order link); every item of one bar size is
 * summed. Left out, as the plant asked (16 Oct 2026): the items with no bar size (the former
 * 'Other' row). Miss roll (the plant, 9 Dec 2026 — "please add in finished stock"): the seven sized MISS ROLL TMT BAR
 * items of their list (MISS_ROLL_CODES) are in, each size its own "Miss roll 8 mm" row after the bars, counted in the
 * total and also given apart (missRollMt). Any other miss roll item (e.g. F01140300021 "MISS ROLL TMT BAR", no size)
 * stays out until the plant asks.
 */
import type { Env } from '../../config/env';
import type { RmdStockReport } from '../../contracts';
import { readErpRmdStock, type RmdStockMove } from '../../integrations/erp/cache';
import { MSG } from '../../shared/messages';

/** A TMT bar's size from its name ("MS TMT BAR 12 MM SL" → 12); null for anything else (rings, round bar, unsized). */
export function barSizeOf(name: string): number | null {
  if (!/TMT/i.test(name)) return null;
  const m = /(\d+(?:\.\d+)?)\s*MM\b/i.exec(name);
  return m ? Number(m[1]) : null;
}

/** A received item as Finished stock by size names it ("12 mm"); null for a miss roll or an unsized item. */
export function barLabelOf(name: string): string | null {
  if (/^MISS ROLL/i.test(name.trim())) return null;
  const mm = barSizeOf(name);
  if (mm !== null) return `${mm} mm`;
  const round = /ROUND BAR\s*(\d+(?:\.\d+)?)\s*MM/i.exec(name);
  return round ? `Round ${round[1]} mm` : null;
}

/** The plant's miss roll items to show in Finished stock (9 Dec 2026): 8, 10, 12, 16, 20, 25, 32 mm. */
export const MISS_ROLL_CODES = new Set([
  'F01140200007', 'F01140200001', 'F01140200002', 'F01140200003', 'F01140200004', 'F01140200005', 'F01140200006',
]);
const isMissRoll = (name: string) => /^MISS ROLL/i.test(name.trim());

/** The items shown: a sized TMT bar that is not a miss roll, and the plant's sized miss roll items. */
function shownItems(items: { code: string; name: string }[]) {
  return items.map((i) => ({ ...i, sizeMm: barSizeOf(i.name), missRoll: isMissRoll(i.name) }))
    .filter((i) => i.sizeMm !== null && (!i.missRoll || MISS_ROLL_CODES.has(i.code)));
}
/** Below this an item is nil, not stock (the ERP's own rounding): it isn't shown. */
const MIN_MT = 0.05;
/** Summed in kg (the ERP's 3 decimals of MT) so 50.205 rounds to 50.21 as the ERP does, not 50.20. */
const kg = (mt: number) => Math.round(mt * 1000);
const mtOf = (kgs: number) => Math.round(kgs / 10) / 100;

/**
 * Every shown item, in its bar-size row (smallest first, then the miss roll rows, smallest first); each item's stock =
 * Σ net movement up to asOf. An item or row at 0 isn't shown.
 */
export function stockBySize(moves: RmdStockMove[], asOf: string, items: { code: string; name: string }[]): RmdStockReport['sizes'] {
  const SHOWN = shownItems(items);
  const ITEM = new Map(SHOWN.map((i) => [i.code, i]));
  const byItem = new Map<string, number>(SHOWN.map((i) => [i.code, 0]));
  for (const m of moves) {
    if (!ITEM.has(m.item) || m.date > asOf) continue;
    byItem.set(m.item, byItem.get(m.item)! + kg(m.netMt));
  }
  const groups = new Map<string, { sizeMm: number | null; missRoll: boolean; items: { code: string; name: string; kg: number }[] }>();
  for (const i of SHOWN) {
    const key = i.missRoll ? `miss-${i.sizeMm}` : String(i.sizeMm);
    const g = groups.get(key) ?? { sizeMm: i.sizeMm, missRoll: i.missRoll, items: [] };
    g.items.push({ code: i.code, name: i.name, kg: byItem.get(i.code)! });
    groups.set(key, g);
  }
  return [...groups].map(([key, g]) => ({
    key,
    label: g.missRoll ? `Miss roll ${g.sizeMm} mm` : `${g.sizeMm} mm`,
    sizeMm: g.sizeMm,
    ...(g.missRoll ? { missRoll: true } : {}),
    stockMt: mtOf(g.items.reduce((a, i) => a + i.kg, 0)),
    items: g.items.map((i) => ({ code: i.code, name: i.name, stockMt: mtOf(i.kg) }))
      .filter((i) => i.stockMt >= MIN_MT)
      .sort((a, b) => b.stockMt - a.stockMt || a.name.localeCompare(b.name)),
  })).filter((g) => g.stockMt >= MIN_MT)
    .sort((a, b) => Number(!!a.missRoll) - Number(!!b.missRoll) || (a.sizeMm ?? Infinity) - (b.sizeMm ?? Infinity));
}

export function rmdStock(env: Env, asOf: string): RmdStockReport {
  const cache = readErpRmdStock(env);
  const moves = cache?.moves ?? [];
  const sizes = stockBySize(moves, asOf, cache?.items ?? []);
  return {
    asOf,
    erp: {
      connection: cache ? 'up' : 'down',
      message: cache ? MSG.ERP_UP : MSG.ERP_NOT_SYNCED,
      syncedAt: cache?.syncedAt ?? null,
      lastDate: moves.at(-1)?.date ?? null,
    },
    sizes,
    totalMt: mtOf(sizes.reduce((a, s) => a + kg(s.stockMt), 0)),
    missRollMt: mtOf(sizes.filter((s) => s.missRoll).reduce((a, s) => a + kg(s.stockMt), 0)),
  };
}
