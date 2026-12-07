import {
  AssetRarity,
  AssetType,
} from '../../assetData/schemas/assetData.schema';
import type { CatalogItem } from '../../catalog/catalog.data';
import { DAY_MS } from './store-calendar';
import {
  DEAL_COOLDOWN_DAYS,
  DEAL_DEEP_DAYS,
  DEAL_DEEP_PCT,
  DEAL_MIN_DAYS,
  MAX_SHARE_DAILY,
  MAX_SHARE_SALE,
  salePrice,
  type DealInstrument,
} from './discount';

/**
 * ADM-12 Deals and bundles (M26): the "Checks" panel for a proposed deal,
 * the same Discount Engine rules the store applies at runtime (#1–4,
 * #6–11, #14–15), as a list (#7 and #15 always shown, A5 2026-11-25) live ops can read before sending a draft for
 * Bilkesh's sign-off (#32). Nothing here writes.
 */

export type DealCheckId =
  | 'band'
  | 'rg_pool'
  | 'age'
  | 'deep'
  | 'never'
  | 'returned'
  | 'cooldown'
  | 'stacking'
  | 'car_week'
  | 'slot_fixed'
  | 'share';

export interface DealCheck {
  id: DealCheckId;
  ok: boolean;
  text: string;
}

/** Depth bands (Discount Engine #6): Daily Deal 20–30 %, Seasonal Sale 25–50 %. */
export const DEAL_BANDS: Record<DealInstrument, [number, number]> = {
  daily_deal: [20, 30],
  seasonal_sale: [25, 50],
};

export interface DealCheckInput {
  item: CatalogItem;
  instrument: DealInstrument;
  pct: number;
  /** When the deal would start (Daily Deal: the Riyadh day start). */
  at: Date;
  /** In the rotation pool now (released, sellable). */
  inPool: boolean;
  resting: boolean;
  /** In a Re-Drop week or returned within its due window (#4). */
  returned: boolean;
  earnedEdition: boolean;
  daysSinceDrop: number;
  lastDealEnd: Date | null;
  lastDealId: string | null;
  /** This deal's own id (a sale re-checked against itself is not a cooldown). */
  dealId: string;
  /** Another deal on this item at `at` (no stacking, #10), or null. */
  otherDeal: string | null;
  /** Other discounted RG items at `at`, this item not counted. */
  othersOnDeal: number;
  rgCatalog: number;
  /** A Seasonal Sale is live at `at` (catalog share 30 %, #9). */
  saleLive: boolean;
  /** Daily Deal only: a car was (or is planned as) the Daily Deal in the 7 days before (#15). */
  carDealThisWeek: boolean;
  /** Daily Deal only: the day's deal slot is already fixed with another item. */
  slotFixedWith: string | null;
}

export interface DealCheckResult {
  itemCode: string;
  listRg: number | null;
  priceRg: number | null;
  /** Catalog share after this deal, in % (one decimal). */
  shareAfterPct: number;
  shareCapPct: number;
  checks: DealCheck[];
  ok: boolean;
}

const pct1 = (x: number) => Math.round(x * 1000) / 10;

/** The checks in the board's order; rule-specific rows only where they apply. */
export function dealChecks(i: DealCheckInput): DealCheckResult {
  const [lo, hi] = DEAL_BANDS[i.instrument];
  const name = i.instrument === 'daily_deal' ? 'Daily Deal' : 'Seasonal Sale';
  const checks: DealCheck[] = [
    {
      id: 'band',
      ok: Number.isInteger(i.pct) && i.pct >= lo && i.pct <= hi,
      text: `Depth in the ${name} band ${lo}–${hi}%`,
    },
    {
      id: 'rg_pool',
      ok: i.item.priceRg !== null && i.inPool,
      text: 'RG item in the rotation pool',
    },
    {
      id: 'age',
      ok: i.daysSinceDrop >= DEAL_MIN_DAYS,
      text: '30+ days past its drop, not in debut week',
    },
  ];
  checks.push({
    id: 'never',
    ok:
      i.item.rarity !== AssetRarity.ROYAL &&
      !i.item.limited &&
      !i.earnedEdition &&
      !i.resting,
    text: 'Not Limited, Royal, resting or an Earned Edition',
  });
  if (i.returned) {
    checks.push({
      id: 'returned',
      ok: false,
      text: 'A Re-Drop returns at full list price',
    });
  }
  checks.push(
    {
      id: 'cooldown',
      ok:
        !i.lastDealEnd ||
        i.lastDealId === i.dealId ||
        i.at.getTime() - i.lastDealEnd.getTime() >= DEAL_COOLDOWN_DAYS * DAY_MS,
      text: 'Not discounted in the last 60 days',
    },
    // A5: #7 and #15 always listed, as on the board.
    {
      id: 'deep',
      ok: i.pct < DEAL_DEEP_PCT || i.daysSinceDrop >= DEAL_DEEP_DAYS,
      text: '40–50% only on items 90+ days past their drop',
    },
  );
  if (i.instrument === 'daily_deal') {
    checks.push({
      id: 'car_week',
      ok: i.item.type !== AssetType.CAR_SKIN || !i.carDealThisWeek,
      text: 'A car is the Daily Deal at most once a week',
    });
  }
  checks.push({
    id: 'stacking',
    ok: i.otherDeal === null,
    text:
      i.otherDeal === null
        ? 'No other deal on this item (no stacking)'
        : `No other deal on this item (no stacking): on ${i.otherDeal}`,
  });
  if (i.slotFixedWith !== null) {
    checks.push({
      id: 'slot_fixed',
      ok: false,
      text: `This day's Daily Deal is already set (${i.slotFixedWith})`,
    });
  }
  const cap =
    i.instrument === 'seasonal_sale' || i.saleLive
      ? MAX_SHARE_SALE
      : MAX_SHARE_DAILY;
  const share = i.rgCatalog > 0 ? (i.othersOnDeal + 1) / i.rgCatalog : 1;
  checks.push({
    id: 'share',
    ok: share <= cap,
    text: `Catalog share after: ${pct1(share)}% of ${pct1(cap)}%`,
  });
  const listRg = i.item.priceRg;
  return {
    itemCode: i.item.code,
    listRg,
    priceRg: listRg === null ? null : salePrice(listRg, i.pct),
    shareAfterPct: pct1(share),
    shareCapPct: pct1(cap),
    checks,
    ok: checks.every((c) => c.ok),
  };
}
