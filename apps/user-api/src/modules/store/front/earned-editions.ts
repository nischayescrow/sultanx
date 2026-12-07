import type { CatalogItem } from '../../catalog/catalog.data';
import type { EarnedEditionsConfig } from '../../config/keys/earned-editions.schema';
import type { StoreConfig } from '../../config/keys/store.schema';
import { storeItem } from './store-items';

/** Item id → the store item as a live-ops Earned Edition. */
export type EarnedOverlay = ReadonlyMap<string, CatalogItem>;

/**
 * M21 · STO-28: the `earned_editions` rows as store items (Store Catalog #4,
 * Categories #25). A listed item keeps its rarity and art, sells RC only at
 * the row's price (its RG price goes: never RG, never discounted) and carries
 * the Earned badge. A row that is no longer a store item is skipped.
 * BF25: with `at`, a row whose `golive_at` is still ahead is skipped (not
 * live yet); without it every row counts (the deal guard, the inventory tag).
 */
export function earnedOverlay(
  cfg: EarnedEditionsConfig,
  at?: Date,
): Map<string, CatalogItem> {
  const out = new Map<string, CatalogItem>();
  for (const row of cfg.items) {
    if (at && !earnedLive(row, at)) continue;
    const item = storeItem(row.item);
    if (!item) continue;
    out.set(item.code, {
      ...item,
      earnedEdition: true,
      priceRc: row.price_rc,
      priceRg: null,
    });
  }
  return out;
}

/** BF25: a row is live from its `golive_at` (no value = live). */
export function earnedLive(
  row: EarnedEditionsConfig['items'][number],
  at: Date,
): boolean {
  return !row.golive_at || Date.parse(row.golive_at) <= at.getTime();
}

/** The item as the store sells it now (the Earned Edition row wins). */
export function asSold(earned: EarnedOverlay, item: CatalogItem): CatalogItem {
  return earned.get(item.code) ?? item;
}

/**
 * BF10: the item ids that are Earned Editions now through the live-ops roster
 * (rows that are still store items), for the inventory read's `earnedEdition`
 * flag: the Garage shows the Earned tag from it (Kanak M21 #8).
 */
export function earnedCodes(cfg: EarnedEditionsConfig): Set<string> {
  return new Set(earnedOverlay(cfg).keys());
}

/** One refused `store` pick: its payload path and why. */
export interface EarnedDealIssue {
  path: string;
  message: string;
}

/**
 * BF10 (Kanak M21 #9): the `store` config's Daily Deal overrides and Seasonal
 * Sale rows that pick an item on the `earned_editions` roster. Earned Editions
 * are RC only and never discounted (Store Catalog #4, Discount Engine #5); the
 * store schema alone can't see the roster. A row whose day / window is over is
 * history and passes; the runtime already keeps listed items out of deals.
 */
export function earnedDealIssues(
  store: Pick<StoreConfig, 'daily_deal' | 'sales'>,
  earned: ReadonlySet<string>,
  today: string,
  at: Date,
): EarnedDealIssue[] {
  const issues: EarnedDealIssue[] = [];
  const why = (code: string) =>
    `${code} is an Earned Edition (RC only, never discounted)`;
  store.daily_deal.overrides.forEach((o, i) => {
    if (o.day >= today && earned.has(o.item)) {
      issues.push({
        path: `daily_deal.overrides.${i}.item`,
        message: why(o.item),
      });
    }
  });
  store.sales.forEach((sale, i) => {
    if (Date.parse(sale.ends_at) <= at.getTime()) return;
    sale.items.forEach((row, j) => {
      if (earned.has(row.item)) {
        issues.push({
          path: `sales.${i}.items.${j}.item`,
          message: why(row.item),
        });
      }
    });
  });
  return issues;
}
