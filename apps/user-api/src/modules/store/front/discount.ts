import {
  AssetRarity,
  AssetType,
} from '../../assetData/schemas/assetData.schema';
import type { CatalogItem } from '../../catalog/catalog.data';
import { DAY_MS } from './store-calendar';
import { CATALOG_ORDER } from './store-items';

/**
 * M17 · Discount Engine (DECIDED 2026-10-26; Battle Pass #5a/5b 2026-11-19).
 *
 * Live at launch: Daily Deal (DSC-001) and Seasonal Sales (DSC-005).
 * Paused: Starter Pack (DSC-006), Bundles (DSC-002 / DSC-004 Event Set).
 * - RG prices only; RC prices are never discounted and no deal grants RC (#1).
 * - Eligible: in the rotation pool, 30+ days past its drop, never in debut
 *   week, never resting (#2). Royal, Limited and Earned Editions never (#1, #3).
 * - 40–50 % only 90+ days past the drop (#7); 60-day cooldown across
 *   instruments (#8); at most 10 % of the RG catalog (30 % in a sale) (#9);
 *   no stacking (#10); round down to 10 RG (#11).
 * - Never discounted (#5): Battle Pass Premium, Premium Plus, catch-up,
 *   subscriptions, RG packs, rentals, plates, auctions, Rename Cards, Earned
 *   Editions. Those SKUs never carry a deal in the purchase pipeline.
 */

export type DealInstrument = 'daily_deal' | 'seasonal_sale';

export interface Deal {
  /** `DSC-001:<day>` or the sale id (SAL-##). */
  id: string;
  instrument: DealInstrument;
  pct: number;
  startsAt: Date;
  endsAt: Date;
}

export const DEAL_MIN_DAYS = 30;
export const DEAL_DEEP_DAYS = 90;
export const DEAL_DEEP_PCT = 40;
export const DEAL_COOLDOWN_DAYS = 60;
export const MAX_SHARE_DAILY = 0.1;
export const MAX_SHARE_SALE = 0.3;

/**
 * SKU prefixes the pipeline never discounts (Discount Engine #5; Battle Pass
 * #5a: Premium Plus has a fixed built-in saving, never deepened).
 */
export const NEVER_DISCOUNTED_SKU =
  /^(bp:|rental:|plate:|auction:|rename:|sub:|rg_pack:)/;

/** Sale price: list × (1 − pct), rounded down to the nearest 10 RG (#11). */
export function salePrice(list: number, pct: number): number {
  return Math.floor((list * (100 - pct)) / 100 / 10) * 10;
}

/** Static eligibility: an RG price, not Royal / Limited / Earned Edition. */
export function staticallyDiscountable(item: CatalogItem): boolean {
  return (
    item.priceRg !== null &&
    item.rarity !== AssetRarity.ROYAL &&
    !item.limited &&
    !item.earnedEdition
  );
}

export interface DealContext {
  /** Days since the item's drop. */
  daysSinceDrop: number;
  /** In the rotation pool (released, not resting). */
  inPool: boolean;
  /** Last day any deal on this item ended (cooldown), or null. */
  lastDealEnd: Date | null;
  /** In a Re-Drop now or returned within its due window (Discount #4: full list price). */
  returned?: boolean;
}

/** Why the item can't be discounted at `pct` now, or null (#1–3, #7, #8). */
export function dealBlock(
  item: CatalogItem,
  pct: number,
  ctx: DealContext,
  now: Date,
): string | null {
  if (!staticallyDiscountable(item)) return 'not discountable';
  if (ctx.returned) return 'a Re-Drop returns at full list price';
  if (!ctx.inPool) return 'not in the rotation pool';
  if (ctx.daysSinceDrop < DEAL_MIN_DAYS)
    return 'less than 30 days past its drop';
  if (pct >= DEAL_DEEP_PCT && ctx.daysSinceDrop < DEAL_DEEP_DAYS) {
    return '40–50 % needs 90+ days past the drop';
  }
  if (
    ctx.lastDealEnd &&
    now.getTime() - ctx.lastDealEnd.getTime() < DEAL_COOLDOWN_DAYS * DAY_MS
  ) {
    return 'discounted in the last 60 days';
  }
  return null;
}

/** Price shown and charged for a currency (RC never discounted). */
export function priceOf(
  item: CatalogItem,
  currency: 'RC' | 'RG',
  deal: Deal | null,
): { list: number; price: number; deal: Deal | null } | null {
  const list = currency === 'RC' ? item.priceRc : item.priceRg;
  if (list === null) return null;
  if (currency === 'RC' || !deal || !staticallyDiscountable(item)) {
    return { list, price: list, deal: null };
  }
  return { list, price: salePrice(list, deal.pct), deal };
}

export interface DailyDealInput {
  day: string;
  dayStart: Date;
  dayEnd: Date;
  depthPct: number;
  /** Candidate items in rotation-pool order (best first). */
  candidates: readonly CatalogItem[];
  ctx: (item: CatalogItem) => DealContext;
  /** A car was the Daily Deal in the last 7 days (#15). */
  carDealThisWeek: boolean;
  /** Items in a live sale (no stacking, #10). */
  onSale: ReadonlySet<string>;
  /** Discounted share of the RG catalog if one more item is added. */
  shareWithOneMore: number;
  saleLive: boolean;
  override: { item: string; depth_pct: number } | null;
}

/**
 * The day's Daily Deal: the override when it is still eligible, else the
 * first eligible candidate (rotation-pool order = performance). Null when
 * nothing is eligible or the catalog share would pass 10 % (30 % in a sale).
 */
export function pickDailyDeal(input: DailyDealInput): {
  item: CatalogItem;
  deal: Deal;
} | null {
  const cap = input.saleLive ? MAX_SHARE_SALE : MAX_SHARE_DAILY;
  if (input.shareWithOneMore > cap) return null;
  const ok = (item: CatalogItem, pct: number) =>
    !input.onSale.has(item.code) &&
    !(item.type === AssetType.CAR_SKIN && input.carDealThisWeek) &&
    dealBlock(item, pct, input.ctx(item), input.dayStart) === null;
  const make = (item: CatalogItem, pct: number) => ({
    item,
    deal: {
      id: `DSC-001:${input.day}`,
      instrument: 'daily_deal' as const,
      pct,
      startsAt: input.dayStart,
      endsAt: input.dayEnd,
    },
  });
  if (input.override) {
    const item = input.candidates.find((c) => c.code === input.override!.item);
    if (item && ok(item, input.override.depth_pct)) {
      return make(item, input.override.depth_pct);
    }
  }
  const item = input.candidates.find((c) => ok(c, input.depthPct));
  return item ? make(item, input.depthPct) : null;
}

export interface SaleItemInput {
  item: CatalogItem;
  pct: number;
}

/**
 * A live sale's items that pass the runtime rules (30 / 90 days, pool,
 * cooldown other than this sale), capped at 30 % of the RG catalog in the
 * configured order. Returns the dropped items with the reason (logged).
 */
export function liveSaleItems(
  rows: readonly SaleItemInput[],
  saleId: string,
  ctx: (item: CatalogItem) => DealContext & { lastDealId: string | null },
  rgCatalogSize: number,
  now: Date,
): { kept: SaleItemInput[]; dropped: { code: string; why: string }[] } {
  const kept: SaleItemInput[] = [];
  const dropped: { code: string; why: string }[] = [];
  const cap = Math.floor(rgCatalogSize * MAX_SHARE_SALE);
  const sorted = [...rows].sort(
    (a, b) =>
      rows.indexOf(a) - rows.indexOf(b) ||
      (CATALOG_ORDER.get(a.item.code) ?? 0) -
        (CATALOG_ORDER.get(b.item.code) ?? 0),
  );
  for (const row of sorted) {
    const c = ctx(row.item);
    const why = dealBlock(
      row.item,
      row.pct,
      c.lastDealId === saleId ? { ...c, lastDealEnd: null } : c,
      now,
    );
    if (why) {
      dropped.push({ code: row.item.code, why });
      continue;
    }
    if (kept.length >= cap) {
      dropped.push({ code: row.item.code, why: 'over 30 % of the RG catalog' });
      continue;
    }
    kept.push(row);
  }
  return { kept, dropped };
}
