import { PlayerAsset } from '@/modules/player-inventory/schema/player-inventory.schema';

/**
 * True when the owned plate is usable. M20 plates are permanent; a pre-M20
 * leased row (expiresAt) counts until it expires (the M20 migration leaves
 * those rows; converting them is an open question).
 */
export function isPlayerAssetActive(
  asset: Pick<PlayerAsset, 'expiresAt'>,
  now: Date = new Date(),
): boolean {
  if (asset.expiresAt == null) {
    return true;
  }
  return new Date(asset.expiresAt) > now;
}

export function findOwnedPlate(
  plates: PlayerAsset[] | undefined,
  plateAssetId: number,
): PlayerAsset | undefined {
  return (plates ?? []).find((plate) => plate.assetId === plateAssetId);
}

export function isOwnedPlateValid(
  plates: PlayerAsset[] | undefined,
  plateAssetId: number,
  now: Date = new Date(),
): boolean {
  const owned = findOwnedPlate(plates, plateAssetId);
  if (!owned) {
    return false;
  }
  return isPlayerAssetActive(owned, now);
}
