import catalogJson from './data/catalog.items.json';
import {
  AssetData,
  AssetRarity,
  AssetType,
  PlateOwnershipModel,
} from '../assetData/schemas/assetData.schema';
import type { MongoEntity } from '@/types/common.type';

/**
 * M15 · P6.1 item master. One server catalog with the permanent GDD item ids
 * (`PREFIX-###`), built from the GDD by `tools/m15_catalog/build_catalog.py`
 * (Store Catalog, Categories, Car Instance & Kit, Rank Rewards, Daily Reward,
 * Battle Pass S1). The JSON is the source; `assetData` rows mirror it
 * (migration 20261116130000-m15Catalog) for the admin panel and legacy joins.
 * Until a row exists, the API serves the catalog entry itself.
 */
export type CatalogSource =
  | 'store'
  | 'starter'
  | 'vip'
  | 'tournament'
  | 'rank'
  | 'daily'
  | 'daily_exclusive'
  | 'bp'
  | 'kit'
  | 'model';

export type KitSlot =
  'rims' | 'underglow' | 'exhaust' | 'engine' | 'horn' | 'decal' | 'trail';

/**
 * M26c · ADM-15 lifecycle (Lobby Config #31): Draft · Scheduled · Live ·
 * Archived, never deleted. GDD seed items carry none (published; the drop
 * calendar releases them).
 */
export type CatalogLifecycle = 'draft' | 'scheduled' | 'live' | 'archived';

export interface CatalogItem {
  /** Permanent GDD item id, e.g. DEC-041, CAR-004, CAR-004-K2, STK-S01. */
  code: string;
  /** Inventory asset type; null for non-inventory items (RNC Rename Card). */
  type: AssetType | null;
  /** Fixed numeric asset id (same in every environment); null when type is. */
  assetId: number | null;
  name: string;
  rarity: AssetRarity | null;
  priceRc: number | null;
  priceRg: number | null;
  /** Free to every player (starter car / character). */
  free: boolean;
  limited: boolean;
  /** Not listed in the store (starter, VIP …). */
  hidden: boolean;
  /** Never sold anywhere: rank, BP, Day 7, kit, VIP, tournament, starter … */
  neverSold: boolean;
  /** RC-only prestige line: keeps its rarity, adds an 'Earned' badge. */
  earnedEdition: boolean;
  source: CatalogSource;
  /** Kit items: their themed car. */
  carCode: string | null;
  kitSlot: KitSlot | null;
  /** Themed cars: their model. */
  modelCode: string | null;
  /** Release text from the Store Catalog (first Thursday on sale). */
  release: string | null;
  /** Name / art / model still to be authored (placeholder). */
  placeholder: boolean;
  description: string | null;
  /** Existing dev catalog row this item maps onto (type, id, old name). */
  legacy: { type: AssetType; assetId: number; name: string } | null;
  /** Themed cars: kit item ids K1…Kn in ladder order. */
  kit?: string[];
  kitCount?: number;
  /** Starter Stickers equipped at sign-up: slot 1–5. */
  equipSlot?: number | null;
  /** Rename Card packs (Store Catalog #5). */
  packs?: { qty: number; priceRg: number }[];
  consumable?: boolean;
  /** Photo packs (PHO-001…003): the build photo asset ids in the pack. */
  photos?: number[];
  /** Photo packs: photos still to be made (art). */
  photosToMake?: number;
  /** M26c · ADM-15 lifecycle; unset = published (seed items). */
  lifecycle?: CatalogLifecycle;
  /** M26c · a date release set in ADM-15b (ISO); unset = the drop calendar. */
  releaseAt?: string | null;
  /** M26c · ADM-15b art key (art the client ships); unset = the asset id's art. */
  art?: string | null;
  /**
   * BF30 (Maulik §91.3): interim art until the item's own art lands; the
   * client draws `artFrom`'s art (S1 Sandstorm items → the BP1 item they
   * recolour, kits → that car's kit piece). The swap is a data change.
   */
  artTemp?: boolean;
  artFrom?: string;
}

export interface CatalogFile {
  source: string;
  defaultPlate: {
    assetId: number;
    displayNumber: string;
    rarity: AssetRarity;
    countries: string[];
  };
  kitLadder: Record<string, KitSlot[]>;
  items: CatalogItem[];
}

export const CATALOG: CatalogFile = catalogJson as unknown as CatalogFile;

/**
 * M26c · the GDD seed as built (catalog.items.json), never changed at run
 * time. `CATALOG.items` is the live catalog: this seed plus the ADM-15 edits
 * and new items (`catalog-overlay.ts`), refreshed in place.
 */
export const SEED_ITEMS: readonly Readonly<CatalogItem>[] = Object.freeze(
  structuredClone(CATALOG.items).map((item) => Object.freeze(item)),
);

/** GCC plate countries (Number Plate Economy #5). */
export const PLATE_COUNTRIES = CATALOG.defaultPlate.countries;

/** The shared default plate '4235' (no code letter; Number Plate #3). */
export const DEFAULT_PLATE_ASSET_ID = CATALOG.defaultPlate.assetId;

export const CATALOG_BY_CODE: ReadonlyMap<string, CatalogItem> = new Map(
  CATALOG.items.map((item) => [item.code, item]),
);

function refKey(type: AssetType, assetId: number): string {
  return `${type}:${assetId}`;
}

export const CATALOG_BY_REF: ReadonlyMap<string, CatalogItem> = new Map(
  CATALOG.items
    .filter((item) => item.type && item.assetId !== null)
    .map((item) => [refKey(item.type!, item.assetId!), item]),
);

export function catalogItem(code: string): CatalogItem | undefined {
  return CATALOG_BY_CODE.get(code);
}

/** Build photo asset id → its photo pack (Store Catalog; Ashish 2026-11-18). */
export const PHOTO_PACK_BY_ASSET_ID: ReadonlyMap<number, CatalogItem> = new Map(
  CATALOG.items.flatMap((item) =>
    (item.photos ?? []).map((assetId) => [assetId, item] as const),
  ),
);

/** The pack a build photo belongs to (PHO-001 Desert, -002 Racing, -003 Royal). */
export function photoPackOf(assetId: number): CatalogItem | undefined {
  return PHOTO_PACK_BY_ASSET_ID.get(assetId);
}

/**
 * BF70 · TC-304: the photos that come with a photo pack (none for anything
 * else). Owning a pack means owning its photos: every grant of the pack adds
 * them, the Garage lists them instead of the pack, and equipping the pack
 * puts on the first one.
 */
export function packPhotosOf(type: AssetType, assetId: number): number[] {
  if (type !== AssetType.PHOTO) return [];
  return catalogItemByRef(type, assetId)?.photos ?? [];
}

export function catalogItemByRef(
  type: AssetType,
  assetId: number,
): CatalogItem | undefined {
  return CATALOG_BY_REF.get(refKey(type, assetId));
}

/** Starter loadout catalog items (Garage › Starter Loadout). */
export const STARTER_CATALOG_CODES: readonly string[] = CATALOG.items
  .filter((item) => item.source === 'starter')
  .map((item) => item.code);

/** Day 7 exclusives: never sold, never given again (MF4 guard list). */
export const DAILY_EXCLUSIVE_CODES: readonly string[] = CATALOG.items
  .filter((item) => item.source === 'daily_exclusive')
  .map((item) => item.code);

/** Asset id of the model a themed car belongs to (car_skin parent). */
function modelAssetId(item: CatalogItem): number | undefined {
  if (!item.modelCode) return undefined;
  return CATALOG_BY_CODE.get(item.modelCode)?.assetId ?? undefined;
}

/** Catalog fields written onto an assetData row's metaData. */
export function catalogMetaData(item: CatalogItem): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    itemCode: item.code,
    catalogSource: item.source,
  };
  if (item.hidden) meta.hidden = true;
  if (item.neverSold) meta.neverSold = true;
  if (item.earnedEdition) meta.earnedEdition = true;
  if (item.limited) meta.limited = true;
  if (item.priceRc !== null) meta.priceRc = item.priceRc;
  if (item.priceRg !== null) meta.priceRg = item.priceRg;
  if (item.carCode) meta.carCode = item.carCode;
  if (item.kitSlot) meta.kitSlot = item.kitSlot;
  if (item.modelCode) meta.modelCode = item.modelCode;
  if (item.placeholder) meta.placeholder = true;
  const parent =
    item.type === AssetType.CAR_SKIN ? modelAssetId(item) : undefined;
  if (parent !== undefined) meta.parentAssetId = parent;
  return meta;
}

/**
 * The catalog entry as an `assetData`-shaped row, for items whose row is not
 * in the database yet (served before / without the M15 migration).
 */
export function virtualAssetRow(
  item: CatalogItem,
): MongoEntity<AssetData> | null {
  if (!item.type || item.assetId === null) return null;
  return {
    assetName: { en: item.name, ar: null },
    assetType: item.type,
    assetId: item.assetId,
    description: { en: item.description, ar: null },
    rarity: item.rarity ?? undefined,
    metaData: catalogMetaData(item),
    isActive: true,
  } as unknown as MongoEntity<AssetData>;
}

/** The shared default plate as an assetData-shaped row. */
export function defaultPlateRow(): MongoEntity<AssetData> {
  const plate = CATALOG.defaultPlate;
  return {
    assetName: { en: plate.displayNumber, ar: null },
    assetType: AssetType.NUMBER_PLATE_NUMBER,
    assetId: plate.assetId,
    description: {
      en: 'Shared default plate of every new account (no code letter, not unique, never sold).',
      ar: null,
    },
    rarity: plate.rarity,
    metaData: {
      displayNumber: plate.displayNumber,
      defaultPlate: true,
      hidden: true,
      neverSold: true,
      catalogSource: 'starter',
      plateOwnershipModel: PlateOwnershipModel.PERMANENT,
    },
    isActive: true,
  } as unknown as MongoEntity<AssetData>;
}

/** Catalog row (or the default plate) for a type + asset id, if any. */
export function virtualRowByRef(
  type: AssetType,
  assetId: number,
): MongoEntity<AssetData> | null {
  if (
    type === AssetType.NUMBER_PLATE_NUMBER &&
    assetId === DEFAULT_PLATE_ASSET_ID
  ) {
    return defaultPlateRow();
  }
  const item = catalogItemByRef(type, assetId);
  return item ? virtualAssetRow(item) : null;
}
