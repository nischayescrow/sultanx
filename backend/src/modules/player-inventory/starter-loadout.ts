import {
  AssetData,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';
import {
  CATALOG,
  CATALOG_BY_CODE,
  DEFAULT_PLATE_ASSET_ID,
  STARTER_CATALOG_CODES,
  catalogItem,
  type CatalogItem,
} from '@/modules/catalog/catalog.data';
import { kitItemsOf } from '@/modules/car-config/utils/kit-loadout.util';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import { FIELD_BY_TYPE } from './inventory.fields';
import { PlayerAsset } from './schema/player-inventory.schema';
import { FALLBACK_PLATE_COUNTRY, PLATE_COUNTRY_FROM } from './plate-country';

/**
 * Starter loadout for new accounts (Garage › Starter Loadout; M15 moves the
 * M06 list into the catalog): every catalog item with source `starter` —
 * CHR-001 Desert Rider, CAR-001 Stallion Standard (car + model), the hidden
 * NFR-S01 / TTL-S01 (equipped), the Starter Stickers — plus the shared
 * default plate 4235 and the L1 level reward (granted through the level
 * reward ledger, PlayerInventoryService.create). Granted once at account
 * creation; existing accounts get it from migration 20261116130000-m15Catalog.
 *
 * BF9 §39 (Garage › Starter Loadout "Default set rule"; Ashish 2026-11-23):
 * the starter list is the whole default set. Paid catalog items are never in
 * it, and the live-ops default set (`gameData` source DEFAULT_SYSTEM) is not
 * granted to normal accounts (QA "grant all" on dev / staging test accounts
 * only). CAR-001 comes with its Common kit (CAR-001-K1 Rims, CAR-001-K2 Neon
 * Underglow: kit-only items, source `kit`) pre-installed; every other car
 * slot starts on stock (null).
 */
export const OWNERSHIP_SOURCE = {
  STARTER: 'starter',
  DEFAULT: 'default',
  MIGRATION: 'migration',
  /** Kit items of a themed car ('kit — theme name', Car Instance & Kit #7). */
  KIT: 'kit',
  /** QA "grant all" on a dev / staging test account (BF9 §39). */
  QA: 'qa',
} as const;

/** Catalog starter items held in the typed inventory lists (not stickers). */
export const STARTER_ITEM_CODES: readonly string[] =
  STARTER_CATALOG_CODES.filter(
    (code) => catalogItem(code)?.type !== AssetType.STICKER,
  );

/**
 * Starter Stickers (Chat #13, GDD 2026-11-16; Ashish 11-16 §22 #8): the 12
 * animated emojis of the game build are STK-S01…S12, free and owned by every
 * Captain. IDs are permanent.
 */
export const STARTER_STICKER_CODES: readonly string[] = CATALOG.items
  .filter((item) => /^STK-S\d{2}$/.test(item.code))
  .map((item) => item.code);

/** Sticker slots on the in-match panel (Chat #11: 5 equipped, slot order). */
export const STICKER_SLOTS = 5;

/** S01–S05 are equipped in slots 1–5 at sign-up (Chat #13). */
export const STARTER_EQUIPPED_STICKERS: readonly string[] =
  STARTER_STICKER_CODES.slice(0, STICKER_SLOTS);

/**
 * Sticker inventory: owned STK codes (catalog rows since M15) + the 5
 * equipped slots (code or null). Granted at sign-up; accounts that own no
 * sticker get the same grant once (idempotent backfill).
 */
export function starterStickerFields(): {
  stickerCodes: string[];
  stickerSlots: (string | null)[];
} {
  return {
    stickerCodes: [...STARTER_STICKER_CODES],
    stickerSlots: [...STARTER_EQUIPPED_STICKERS],
  };
}

/** Filter for accounts that own no sticker yet (backfill target). */
export const NO_STICKERS_FILTER = {
  $or: [{ stickerCodes: { $exists: false } }, { stickerCodes: { $size: 0 } }],
};

/** Source + date of the Starter Stickers (M15 ownership record). */
export function starterStickerGrants(at: Date) {
  return STARTER_STICKER_CODES.map((code) => ({
    code,
    source: OWNERSHIP_SOURCE.STARTER,
    acquiredAt: at,
  }));
}

/**
 * Every GDD item id the starter grant resolves from the catalog (rows or the
 * item master). Stickers live in `stickerCodes`.
 */
export const STARTER_LOADOUT_CODES: readonly string[] = [...STARTER_ITEM_CODES];

/** Starter themed cars (CAR-001 Stallion Standard). */
export const STARTER_CARS: readonly CatalogItem[] = STARTER_ITEM_CODES.map(
  (code) => catalogItem(code),
).filter(
  (item): item is CatalogItem =>
    item?.type === AssetType.CAR_SKIN && item.assetId !== null,
);

/** Asset id of the model a starter car belongs to (MDL-001 for CAR-001). */
export function starterCarModelId(car: CatalogItem): number | null {
  const model = car.modelCode ? CATALOG_BY_CODE.get(car.modelCode) : undefined;
  return model?.assetId ?? null;
}

/**
 * Adds the kit items of every starter car the payload owns (CAR-001 Common
 * kit: K1 Rims + K2 Neon Underglow), account-wide with source `kit` (Car
 * Instance & Kit #5, #7). Returns the kit item codes added.
 */
export function applyStarterKit(payload: UpdatePlayerInventoryDto): string[] {
  const doc = payload as unknown as InventoryPayload;
  const added: string[] = [];
  const skins = (doc.ownCarSkins as PlayerAsset[] | undefined) ?? [];
  for (const car of STARTER_CARS) {
    if (!skins.some((row) => row.assetId === car.assetId)) continue;
    for (const kit of kitItemsOf(car)) {
      const field = FIELD_BY_TYPE.get(kit.type!);
      if (!field) continue;
      const owned = (doc[field.own] as PlayerAsset[] | undefined) ?? [];
      if (!owned.some((row) => row.assetId === kit.assetId)) {
        owned.push({
          assetId: kit.assetId!,
          isNew: false,
          source: OWNERSHIP_SOURCE.KIT,
        });
        owned.sort((a, b) => a.assetId - b.assetId);
        added.push(kit.code);
      }
      doc[field.own] = owned;
    }
  }
  return added;
}

/** `type:assetId` of every item a new account owns (the whole default set). */
export function starterOwnedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const code of STARTER_ITEM_CODES) {
    const item = catalogItem(code);
    if (item?.type && item.assetId !== null) {
      keys.add(`${item.type}:${item.assetId}`);
    }
  }
  for (const car of STARTER_CARS) {
    const model = starterCarModelId(car);
    if (model !== null) keys.add(`${AssetType.CAR_MODEL}:${model}`);
    for (const kit of kitItemsOf(car)) keys.add(`${kit.type}:${kit.assetId}`);
  }
  keys.add(`${AssetType.NUMBER_PLATE_NUMBER}:${DEFAULT_PLATE_ASSET_ID}`);
  return keys;
}

/**
 * The shared default plate 4235. It starts on UAE (the fallback) marked
 * `default`; the device region sent after sign-up replaces it with the GCC
 * country (Ashish §22 #3). The Captain can change it any time.
 */
export function defaultPlateAsset(): PlayerAsset {
  return {
    assetId: DEFAULT_PLATE_ASSET_ID,
    isNew: false,
    source: OWNERSHIP_SOURCE.STARTER,
    country: FALLBACK_PLATE_COUNTRY,
    countryFrom: PLATE_COUNTRY_FROM.DEFAULT,
  };
}

type InventoryPayload = Record<string, unknown> & {
  eqpGlobalSkin?: number | null;
  eqpCar?: number | null;
  ownPlateNumbers?: PlayerAsset[];
};

/**
 * Adds the starter rows to a default inventory payload. Single global slots
 * (character, name frame, title) are equipped: starter items win over the
 * default-equip pick. The starter car is owned with its model and becomes the
 * driven car when none is set. Adds the default plate. Returns the item
 * codes applied (unknown / other types are skipped).
 */
export function applyStarterLoadout(
  payload: UpdatePlayerInventoryDto,
  starterRows: readonly MongoEntity<AssetData>[],
): string[] {
  const doc = payload as unknown as InventoryPayload;
  const applied: string[] = [];

  const own = (type: AssetType, assetId: number): boolean => {
    const field = FIELD_BY_TYPE.get(type);
    if (!field) return false;
    const owned = (doc[field.own] as PlayerAsset[] | undefined) ?? [];
    const hit = owned.find((asset) => asset.assetId === assetId);
    if (hit) hit.source = OWNERSHIP_SOURCE.STARTER;
    else {
      owned.push({ assetId, isNew: false, source: OWNERSHIP_SOURCE.STARTER });
      owned.sort((a, b) => a.assetId - b.assetId);
    }
    doc[field.own] = owned;
    return true;
  };

  for (const row of starterRows) {
    const field = FIELD_BY_TYPE.get(row.assetType);
    if (!field) continue;

    if (row.assetType === AssetType.CAR_SKIN) {
      const model = row.metaData?.parentAssetId;
      if (model === undefined || model === null) continue;
      own(AssetType.CAR_SKIN, row.assetId);
      own(AssetType.CAR_MODEL, model);
      if (doc.eqpGlobalSkin === undefined || doc.eqpGlobalSkin === null) {
        doc.eqpGlobalSkin = row.assetId;
        doc.eqpCar = model;
      }
    } else {
      // Only single global slots (frame, title, character); wheels / per car: M16.
      if (!field.eqp || field.slots || field.car) continue;
      own(row.assetType, row.assetId);
      doc[field.eqp] = row.assetId;
    }

    if (row.metaData?.itemCode) applied.push(row.metaData.itemCode);
  }

  const plates = doc.ownPlateNumbers ?? [];
  if (!plates.some((plate) => plate.assetId === DEFAULT_PLATE_ASSET_ID)) {
    plates.push(defaultPlateAsset());
  }
  doc.ownPlateNumbers = plates;

  return applied;
}

/** Marks every owned row without a source as a default-catalog grant. */
export function markDefaultSources(payload: UpdatePlayerInventoryDto): void {
  const doc = payload as unknown as InventoryPayload;
  for (const field of FIELD_BY_TYPE.values()) {
    for (const asset of (doc[field.own] as PlayerAsset[] | undefined) ?? []) {
      asset.source ??= OWNERSHIP_SOURCE.DEFAULT;
    }
  }
}

/** Stamps the acquisition date on every owned row that has none. */
export function stampAcquired<T extends Record<string, unknown>>(
  payload: T,
  at: Date,
): T {
  const doc = payload as unknown as InventoryPayload;
  for (const field of FIELD_BY_TYPE.values()) {
    const owned = doc[field.own] as PlayerAsset[] | undefined;
    if (!owned) continue;
    doc[field.own] = owned.map((asset) => ({
      ...asset,
      acquiredAt: asset.acquiredAt ?? at,
    }));
  }
  return payload;
}
