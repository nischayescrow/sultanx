import { AssetType } from '../../assetData/schemas/assetData.schema';
import {
  CATALOG_BY_CODE,
  catalogItemByRef,
  type CatalogItem,
} from '../../catalog/catalog.data';
import { INVENTORY_FIELDS } from '../../player-inventory/inventory.fields';
import { priceOf, type Deal } from './discount';
import { priceVersions } from './price-version';
import { groupOf, type StoreGroup } from './store-items';

/**
 * M17 client shapes (camelCase like M15 / M16; see
 * docs/m17-store-client-changes.md). Prices are always the server's.
 */

export type CardTag =
  | 'NEW'
  | 'BACK'
  | 'READY_TO_OWN'
  | 'DEAL'
  | 'FOR_YOU'
  | 'LIMITED'
  | 'MOST_WANTED'
  | 'REDROP_READY'
  | 'DEBUT'
  | 'EARNED'
  | 'EVENT'
  | 'TOP_SELLER'
  | null;

export interface StoreCard {
  itemCode: string;
  assetType: string | null;
  assetId: number | null;
  name: string;
  rarity: string | null;
  group: StoreGroup;
  limited: boolean;
  earnedEdition: boolean;
  /** Current prices (RG after a live deal); null = not sold in that currency. */
  priceRc: number | null;
  priceRg: number | null;
  /** RG list price ('was'), set only while a deal is live. */
  listRg: number | null;
  /**
   * BF12 · STO-11b: the version of `priceRc` / `priceRg` (null = not sold in
   * that currency); the quote and the purchase send it back.
   */
  priceVersionRc: string | null;
  priceVersionRg: string | null;
  deal: { id: string; instrument: string; pct: number; endsAt: string } | null;
  tag: CardTag;
  wishlisted: boolean;
  /** Cars: model id + asset id for the 3D preview, kit size. */
  modelCode: string | null;
  modelAssetId: number | null;
  kitCount: number | null;
  /** Photo packs: build photo asset ids (Garage photo art). */
  photos: number[] | null;
}

export interface KitRow {
  itemCode: string;
  name: string;
  kitSlot: string | null;
  assetType: string | null;
  assetId: number | null;
  rarity: string | null;
}

export function kitOf(car: CatalogItem): KitRow[] {
  return (car.kit ?? [])
    .map((code) => CATALOG_BY_CODE.get(code))
    .filter((k): k is CatalogItem => Boolean(k))
    .map((k) => ({
      itemCode: k.code,
      name: k.name,
      kitSlot: k.kitSlot,
      assetType: k.type,
      assetId: k.assetId,
      rarity: k.rarity,
    }));
}

export function toCard(
  item: CatalogItem,
  deal: Deal | null,
  tag: CardTag,
  wishlisted: boolean,
): StoreCard {
  const rg = priceOf(item, 'RG', deal);
  const model = item.modelCode
    ? CATALOG_BY_CODE.get(item.modelCode)
    : undefined;
  return {
    itemCode: item.code,
    assetType: item.type,
    assetId: item.assetId,
    name: item.name,
    rarity: item.rarity,
    group: groupOf(item),
    limited: item.limited,
    earnedEdition: item.earnedEdition,
    priceRc: item.priceRc,
    priceRg: rg ? rg.price : null,
    listRg: rg?.deal ? rg.list : null,
    ...priceVersions(item, deal),
    deal: rg?.deal
      ? {
          id: rg.deal.id,
          instrument: rg.deal.instrument,
          pct: rg.deal.pct,
          endsAt: rg.deal.endsAt.toISOString(),
        }
      : null,
    tag,
    wishlisted,
    modelCode: item.modelCode,
    modelAssetId: model?.assetId ?? null,
    kitCount: item.type === AssetType.CAR_SKIN ? (item.kit?.length ?? 0) : null,
    photos: item.photos ?? null,
  };
}

/** Owned-row source of a rented car and its kit (G07; Car Trial #7). */
export const RENTAL_SOURCE = 'rental';
/** Owned-row source of a car on a Test Drive (G07; Car Trial #1). */
export const TEST_DRIVE_SOURCE = 'test_drive';
/** G07 timed rows: a car held for a rental / Test Drive is not owned. */
export const TIMED_SOURCES: readonly string[] = [
  RENTAL_SOURCE,
  TEST_DRIVE_SOURCE,
];

/**
 * Item ids the player owns (Store Catalog #2: owned items never show), from
 * the inventory document: every typed owned list + sticker codes. Rented /
 * test-driven rows (G07) are not owned: the car stays buyable (Car Trial #9).
 */
export function ownedCodes(doc: Record<string, unknown> | null): Set<string> {
  const out = new Set<string>();
  if (!doc) return out;
  for (const field of INVENTORY_FIELDS) {
    const list = doc[field.own] as
      { assetId: number; source?: string }[] | undefined;
    for (const row of list ?? []) {
      if (TIMED_SOURCES.includes(row.source ?? '')) continue;
      const item = catalogItemByRef(field.type, row.assetId);
      if (item) out.add(item.code);
    }
  }
  for (const code of (doc.stickerCodes as string[] | undefined) ?? []) {
    out.add(code);
  }
  return out;
}

/** Rental prices (Car Trial & Rental › Rental Prices); never discounted. */
export const RENTAL_PRICES: Readonly<
  Record<string, { d1: number; d3: number; d7: number }>
> = {
  epic: { d1: 150, d3: 360, d7: 650 },
  legendary: { d1: 300, d3: 720, d7: 1300 },
  royal: { d1: 500, d3: 1200, d7: 2100 },
};
