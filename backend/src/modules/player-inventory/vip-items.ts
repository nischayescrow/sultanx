import { AssetType } from '../assetData/schemas/assetData.schema';
import { catalogItemByRef } from '../catalog/catalog.data';

/**
 * VIP-only identity items (catalog source `vip`: NFR-023 VIP Name Frame,
 * TTL-050 VIP Title) equip only while VIP is active (Garage #8; M16).
 * Member cars and monthly accessories stay equippable forever.
 */
export function isVipOnlyItem(type: AssetType, assetId: number): boolean {
  if (type !== AssetType.NAME_FRAME && type !== AssetType.PLAYER_TITLE) {
    return false;
  }
  return catalogItemByRef(type, assetId)?.source === 'vip';
}
