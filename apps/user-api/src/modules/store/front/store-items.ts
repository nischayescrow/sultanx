import { AssetType } from '../../assetData/schemas/assetData.schema';
import {
  CATALOG,
  CATALOG_BY_CODE,
  type CatalogItem,
} from '../../catalog/catalog.data';
import { isComplete, isSellable } from '../../catalog/catalog.rules';
import { onCatalogChange } from '../../catalog/catalog-overlay';
import {
  DAY_MS,
  DROP_WINDOW_DAYS,
  releaseMap,
  type DropDef,
} from './store-calendar';

/**
 * M17 · What the store may sell (Store Catalog #1–10, Store Design #2, #8,
 * #11, #15, #24; Categories #3).
 *
 * - Only `isSellable` catalog items (never-sold, hidden, free, kit, rank,
 *   BP, Day 7, VIP, tournament and starter items never show).
 * - Cars from their drop; standalone items from the launch drop (or the drop
 *   that lists them). Unreleased items never show.
 * - LIMITED items sell only in their drop window (or a Re-Drop week), then
 *   rest in the Archive (Store Design #8).
 * - Souk groups follow the Garage (Store Design #24, Garage #10).
 */

export type StoreGroup =
  'car' | 'accessories' | 'identity' | 'sticker' | 'other';

/** Souk side list order = the Garage's (Garage System #10). */
export const ACCESSORY_TYPES: readonly AssetType[] = [
  AssetType.RIM,
  AssetType.NEON_UNDERGLOW,
  AssetType.EXHAUST_FX,
  AssetType.DRIFT_TRAIL,
  AssetType.DECAL,
  AssetType.PLATE_DECORATION,
  AssetType.ENGINE_SOUND,
  AssetType.HORN_SOUND,
];

export const IDENTITY_TYPES: readonly AssetType[] = [
  AssetType.CHARACTER,
  AssetType.PHOTO,
  AssetType.PHOTO_FRAME,
  AssetType.NAME_FRAME,
  AssetType.PLAYER_TITLE,
];

export function groupOf(item: CatalogItem): StoreGroup {
  if (item.type === AssetType.CAR_SKIN) return 'car';
  if (item.type === AssetType.STICKER) return 'sticker';
  if (item.type && ACCESSORY_TYPES.includes(item.type)) return 'accessories';
  if (item.type && IDENTITY_TYPES.includes(item.type)) return 'identity';
  return 'other';
}

export const RARITY_RANK: Readonly<Record<string, number>> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  royal: 5,
};

export const rarityRank = (item: Pick<CatalogItem, 'rarity'>) =>
  RARITY_RANK[item.rarity ?? ''] ?? 0;

/**
 * Store-sold items: sellable and in a store group (Rename Cards are M21;
 * plates M20). Asset id 0 is a real item on every slot (BF9: a per-car
 * Garage slot is empty when it holds null), so TRL-001, UGL-001, EXH-001,
 * ENG-001 and HRN-001 sell like any other item.
 */
export const STORE_ITEMS: readonly CatalogItem[] = [];

const STORE_BY_CODE = new Map<string, CatalogItem>();

export function storeItem(code: string): CatalogItem | undefined {
  return STORE_BY_CODE.get(code);
}

/** Catalog order (the Garage / board order inside a group). */
export const CATALOG_ORDER: ReadonlyMap<string, number> = new Map();

/**
 * M26c: the lists above follow the live catalog (ADM-15 edits, new items,
 * Draft / Archived), rebuilt in place on every catalog change.
 */
function rebuildStoreItems(): void {
  const items = STORE_ITEMS as CatalogItem[];
  items.length = 0;
  items.push(
    ...CATALOG.items.filter(
      (item) =>
        isSellable(item) && isComplete(item) && groupOf(item) !== 'other',
    ),
  );
  STORE_BY_CODE.clear();
  for (const item of items) STORE_BY_CODE.set(item.code, item);
  const order = CATALOG_ORDER as Map<string, number>;
  order.clear();
  CATALOG.items.forEach((item, i) => order.set(item.code, i));
}

rebuildStoreItems();
onCatalogChange(rebuildStoreItems);

export interface ReleaseIndex {
  releasedAt(code: string): Date | null;
  launch: Date | null;
}

/** Every item of a drop: its cars, their kits and the drop's accessories (EV-028 items). */
export function dropItemCodes(drop: DropDef): string[] {
  const kit = drop.cars.flatMap((c) => CATALOG_BY_CODE.get(c)?.kit ?? []);
  return [...new Set([...drop.cars, ...kit, ...drop.accessories])];
}

export function releaseIndex(drops: readonly DropDef[]): ReleaseIndex {
  const { cars, accessories, launch } = releaseMap(drops);
  return {
    launch,
    releasedAt(code) {
      const item = STORE_BY_CODE.get(code);
      if (!item) return null;
      // M26c · ADM-15b: a date release wins over the drop calendar.
      if (item.releaseAt) return new Date(item.releaseAt);
      if (item.type === AssetType.CAR_SKIN) return cars.get(code) ?? null;
      // A Scheduled item with no date waits for the drop that lists it.
      if (item.lifecycle === 'scheduled') return accessories.get(code) ?? null;
      return accessories.get(code) ?? launch;
    },
  };
}

export function isReleased(
  rel: ReleaseIndex,
  code: string,
  now: Date,
): boolean {
  const at = rel.releasedAt(code);
  return at !== null && at.getTime() <= now.getTime();
}

/** In the item's own 7-day drop window. */
export function inDropWindow(
  rel: ReleaseIndex,
  code: string,
  now: Date,
): boolean {
  const at = rel.releasedAt(code);
  if (!at) return false;
  const t = now.getTime();
  return at.getTime() <= t && t < at.getTime() + DROP_WINDOW_DAYS * DAY_MS;
}

/** Days since the item's release (0 when not released). */
export function daysSinceRelease(
  rel: ReleaseIndex,
  code: string,
  now: Date,
): number {
  const at = rel.releasedAt(code);
  if (!at) return 0;
  return Math.max(0, Math.floor((now.getTime() - at.getTime()) / DAY_MS));
}

/**
 * Why an item cannot be bought now, or null when it can (owned is checked
 * against inventory separately). `redropCodes` = items in a live Re-Drop week.
 */
export function saleBlock(
  code: string,
  rel: ReleaseIndex,
  now: Date,
  resting: ReadonlySet<string>,
  redropCodes: ReadonlySet<string>,
): 'NOT_FOR_SALE' | 'NOT_RELEASED' | 'RESTING' | 'LIMITED_ENDED' | null {
  const item = STORE_BY_CODE.get(code);
  if (!item) return 'NOT_FOR_SALE';
  if (!isReleased(rel, code, now)) return 'NOT_RELEASED';
  if (redropCodes.has(code)) return null;
  if (resting.has(code)) return 'RESTING';
  if (item.limited && !inDropWindow(rel, code, now)) return 'LIMITED_ENDED';
  return null;
}

/** Limited items past their window rest in the Archive (Store Design #8). */
export function limitedResting(
  rel: ReleaseIndex,
  now: Date,
  redropCodes: ReadonlySet<string>,
  /** Last Re-Drop return per item: the rest restarts when that week ends. */
  lastReturn: ReadonlyMap<string, Date> = new Map(),
): { code: string; restedAt: Date }[] {
  return STORE_ITEMS.filter(
    (item) =>
      item.limited &&
      isReleased(rel, item.code, now) &&
      !inDropWindow(rel, item.code, now) &&
      !redropCodes.has(item.code),
  ).map((item) => {
    const windowEnd =
      rel.releasedAt(item.code)!.getTime() + DROP_WINDOW_DAYS * DAY_MS;
    const back = lastReturn.get(item.code);
    const redropEnd = back ? back.getTime() + DROP_WINDOW_DAYS * DAY_MS : 0;
    return {
      code: item.code,
      restedAt: new Date(Math.max(windowEnd, redropEnd)),
    };
  });
}
