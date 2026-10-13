import { PlayerAsset } from '@/modules/player-inventory/schema/player-inventory.schema';

/** True when the owned asset is usable (permanent or lease not yet expired). */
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
