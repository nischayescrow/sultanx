import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import { FIELD_BY_TYPE } from './inventory.fields';
import { PlayerAsset } from './schema/player-inventory.schema';

/**
 * Starter loadout for new accounts (Garage › Starter Loadout; decision A4:
 * new accounts only, no back-fill). Hidden Common items, not for sale,
 * granted and equipped at account creation. Catalog rows are matched by
 * `metaData.itemCode` (migration 20261023052211-m06StarterLoadout).
 */
export const STARTER_ITEM_CODES: readonly string[] = ['NFR-S01', 'TTL-S01'];

/**
 * Starter Stickers (Chat #13, GDD 2026-11-16; Ashish 11-16 §22 #8): the 12
 * animated emojis of the game build are STK-S01…S12, free and owned by every
 * Captain. IDs are permanent.
 */
export const STARTER_STICKER_CODES: readonly string[] = Array.from(
  { length: 12 },
  (_, i) => `STK-S${String(i + 1).padStart(2, '0')}`,
);

/** Sticker slots on the in-match panel (Chat #11: 5 equipped, slot order). */
export const STICKER_SLOTS = 5;

/** S01–S05 are equipped in slots 1–5 at sign-up (Chat #13). */
export const STARTER_EQUIPPED_STICKERS: readonly string[] =
  STARTER_STICKER_CODES.slice(0, STICKER_SLOTS);

/**
 * Minimal sticker inventory until the M15 catalog has sticker rows: owned
 * codes + the 5 equipped slots (code or null). Granted at sign-up; accounts
 * that own no sticker get the same grant once (idempotent backfill).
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

/**
 * Every GDD item id the starter grant resolves from the catalog. Stickers are
 * not catalog rows yet (M15): they live in `stickerCodes`.
 */
export const STARTER_LOADOUT_CODES: readonly string[] = [...STARTER_ITEM_CODES];

type InventoryPayload = Record<string, unknown>;

/**
 * Adds the starter rows to a default inventory payload and equips them.
 * Starter items win over the default-equip pick for their global slot.
 * Returns the item codes that were applied (unknown types are skipped).
 */
export function applyStarterLoadout(
  payload: UpdatePlayerInventoryDto,
  starterRows: readonly MongoEntity<AssetData>[],
): string[] {
  const doc = payload as unknown as InventoryPayload;
  const applied: string[] = [];

  for (const row of starterRows) {
    const field = FIELD_BY_TYPE.get(row.assetType);
    // Only single global slots (frame, title …); slot wheels come with M16.
    if (!field?.eqp || field.slots || field.car) continue;

    const owned = (doc[field.own] as PlayerAsset[] | undefined) ?? [];
    if (!owned.some((asset) => asset.assetId === row.assetId)) {
      owned.push({ assetId: row.assetId, isNew: false });
      owned.sort((a, b) => a.assetId - b.assetId);
    }
    doc[field.own] = owned;
    doc[field.eqp] = row.assetId;

    if (row.metaData?.itemCode) applied.push(row.metaData.itemCode);
  }

  return applied;
}
