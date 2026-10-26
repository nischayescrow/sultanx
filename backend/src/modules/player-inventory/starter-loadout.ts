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
 * Starter sticker set: default Common stickers that fill the 6-slot sticker
 * wheel. Open: the STK-### roster is not authored yet (Store Catalog Open
 * Item 1, SX-084), so the list stays empty until Ashish/Smit publish it.
 */
export const STARTER_STICKER_CODES: readonly string[] = [];

/** Every GDD item id the starter grant resolves from the catalog. */
export const STARTER_LOADOUT_CODES: readonly string[] = [
  ...STARTER_ITEM_CODES,
  ...STARTER_STICKER_CODES,
];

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
