import type { CatalogItem } from '../../catalog/catalog.data';
import type { EarnedEditionsConfig } from '../../config/keys/earned-editions.schema';
import { storeItem } from './store-items';

/** Item id → the store item as a live-ops Earned Edition. */
export type EarnedOverlay = ReadonlyMap<string, CatalogItem>;

/**
 * M21 · STO-28: the `earned_editions` rows as store items (Store Catalog #4,
 * Categories #25). A listed item keeps its rarity and art, sells RC only at
 * the row's price (its RG price goes: never RG, never discounted) and carries
 * the Earned badge. A row that is no longer a store item is skipped.
 */
export function earnedOverlay(
  cfg: EarnedEditionsConfig,
): Map<string, CatalogItem> {
  const out = new Map<string, CatalogItem>();
  for (const row of cfg.items) {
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

/** The item as the store sells it now (the Earned Edition row wins). */
export function asSold(earned: EarnedOverlay, item: CatalogItem): CatalogItem {
  return earned.get(item.code) ?? item;
}
