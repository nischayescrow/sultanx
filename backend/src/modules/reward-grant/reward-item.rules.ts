import type { MongoEntity } from '@/types/common.type';
import {
  AssetType,
  type AssetData,
} from '../assetData/schemas/assetData.schema';

/**
 * Reward items are cosmetics or utility items, never currency or XP: RC and
 * LXP move only through the ledger (M08 guard for rank-up, achievement-tier
 * and level items, incl. legacy catalog fallbacks).
 */
export const NOT_AN_ITEM: ReadonlySet<AssetType> = new Set([
  AssetType.CURRENCY,
  AssetType.XP,
  AssetType.COMBO,
]);

/** Rename Card item ids (Categories #20, Utility `RNC`): the M21 stack, not an inventory asset. */
export const RENAME_CARD_PREFIX = 'RNC-';

type ActiveRow = Pick<MongoEntity<AssetData>, 'assetType' | 'metaData'>;

/** A themed car whose car model isn't in the catalog yet can't be driven, so it isn't given. */
export function isCarWithoutModel(row: ActiveRow): boolean {
  return (
    row.assetType === AssetType.CAR_SKIN &&
    (row.metaData?.parentAssetId ?? null) === null
  );
}

/**
 * BF71 (Level Rewards #14): the item ids that can be given today, from the
 * active catalog rows found for them. A Rename Card needs no row (it goes on
 * its own stack); a currency / XP row is never an item; a car needs its model.
 */
export function deliverableCodes(
  itemCodes: readonly string[],
  activeRows: readonly ActiveRow[],
): Set<string> {
  const active = new Set(
    activeRows
      .filter((row) => !NOT_AN_ITEM.has(row.assetType))
      .filter((row) => !isCarWithoutModel(row))
      .map((row) => row.metaData?.itemCode),
  );
  return new Set(
    itemCodes.filter(
      (code) => code.startsWith(RENAME_CARD_PREFIX) || active.has(code),
    ),
  );
}
