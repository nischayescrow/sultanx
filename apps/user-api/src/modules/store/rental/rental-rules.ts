import { AssetType } from '../../assetData/schemas/assetData.schema';
import type { CatalogItem } from '../../catalog/catalog.data';
import type { StoreConfig } from '../../config/keys/store.schema';
import { rarityRank } from '../front/store-items';

/** Rental terms in real-time days (Car Trial #6). */
export const RENT_DAYS = [1, 3, 7] as const;
export type RentDays = (typeof RENT_DAYS)[number];

export type SaleBlockCode =
  'NOT_FOR_SALE' | 'NOT_RELEASED' | 'RESTING' | 'LIMITED_ENDED' | null;

/**
 * Car Trial #4–#5 (+ Store Design #11, Surfacing #22): RG-priced cars only
 * (Epic, Legendary, Royal); never Rare, member or Battle Pass cars (not
 * store items), never Limited cars outside their sale window (incl. the
 * Archive). Resting Epic+ cars stay rentable (not buyable).
 * `block` = the store's sale block for the car now (null = on sale).
 */
export function canRent(item: CatalogItem, block: SaleBlockCode): boolean {
  if (item.type !== AssetType.CAR_SKIN) return false;
  if (rarityRank(item) < 3 || item.priceRg === null) return false;
  if (block === null) return true;
  return block === 'RESTING' && !item.limited;
}

/**
 * Store Catalog #1: every purchasable car offers a Test Drive (Rare too);
 * Limited cars outside their sale window and resting cars never do.
 */
export function canTestDrive(item: CatalogItem, block: SaleBlockCode): boolean {
  return item.type === AssetType.CAR_SKIN && block === null;
}

/** The server price of a rental (Rental Prices sheet; never discounted). */
export function rentPrice(
  cfg: StoreConfig['rentals'],
  item: CatalogItem,
  days: number,
): number | null {
  const row = cfg.prices[item.rarity as keyof StoreConfig['rentals']['prices']];
  if (!row) return null;
  return days === 1 ? row.d1 : days === 3 ? row.d3 : days === 7 ? row.d7 : null;
}

/** The car's prices on the wire: `{ d1, d3, d7 }` or null (not rentable rarity). */
export function rentPrices(
  cfg: StoreConfig['rentals'],
  item: CatalogItem,
): { d1: number; d3: number; d7: number } | null {
  return (
    cfg.prices[item.rarity as keyof StoreConfig['rentals']['prices']] ?? null
  );
}

/**
 * NT-015 lead time: a 7-day rental is told T-24h, a 1- or 3-day one T-6h
 * (Notifications NT-015; admin `expiring_hours`).
 */
export function noticeLeadMs(
  cfg: StoreConfig['rentals'],
  days: number | null,
): number {
  const h =
    (days ?? 0) >= 7 ? cfg.expiring_hours.long : cfg.expiring_hours.short;
  return h * 3_600_000;
}

/**
 * Test Drive budget (Ashish 2026-10-22): counts driven seconds only. A
 * report may add at most the wall-clock time since the last one (+ slack),
 * never more than what is left.
 */
export function clampDriven(
  reportedS: number,
  sinceLastS: number,
  leftS: number,
  slackS = 5,
): number {
  if (!Number.isFinite(reportedS) || reportedS <= 0) return 0;
  const wall = Math.max(0, sinceLastS) + slackS;
  return Math.max(0, Math.min(Math.floor(reportedS), Math.floor(wall), leftS));
}
