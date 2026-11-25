import { createHash } from 'node:crypto';
import type { CatalogItem } from '../../catalog/catalog.data';
import { priceOf, type Deal } from './discount';

/**
 * BF12 · STO-11b (Store Catalog #12): the version of the price the player
 * sees. Every store read returns it next to the price; the quote and the
 * purchase send it back (never the price itself). The server charges only
 * when its price now has the same version; otherwise it refuses with
 * `PRICE_CHANGED` + the new price and version, so nobody pays a price they
 * did not see. Opaque to the client: a hash of item, currency and price.
 */
export const PRICE_VERSION = /^[a-f0-9]{16}$/;

export function priceVersion(
  itemCode: string,
  currency: 'RC' | 'RG',
  price: number,
): string {
  return createHash('sha256')
    .update(`sto11b|${itemCode}|${currency}|${price}`)
    .digest('hex')
    .slice(0, 16);
}

/** The card's versions per currency (null = not sold in that currency). */
export function priceVersions(
  item: CatalogItem,
  deal: Deal | null,
): { priceVersionRc: string | null; priceVersionRg: string | null } {
  const rc = priceOf(item, 'RC', deal);
  const rg = priceOf(item, 'RG', deal);
  return {
    priceVersionRc: rc ? priceVersion(item.code, 'RC', rc.price) : null,
    priceVersionRg: rg ? priceVersion(item.code, 'RG', rg.price) : null,
  };
}
