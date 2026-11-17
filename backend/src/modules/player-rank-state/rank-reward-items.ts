import { MongoEntity } from '@/types/common.type';
import type { AssetDataService } from '../assetData/assetData.service';
import { AssetData } from '../assetData/schemas/assetData.schema';
import { catalogItem } from '../catalog/catalog.data';
import { RANK_UP_ITEMS } from '../reward-grant/rank-reward.service';
import { PlayerRankNo } from '../user/schemas/user.schema';

/**
 * The rank-up item each full rank shows (Rank Rewards › Rewards sheet), read
 * from the same GDD item ids the grant uses (RANK_UP_ITEMS): Saqr NFR-013,
 * Fursan PDC-010, Ameer DEC-041, Malik PFR-017, Sultan X TTL-013. A rank with
 * no GDD item (Salik), or an id with no active catalog row, is absent: the
 * caller keeps its legacy `player-rank.rewardId` row for it.
 */
export async function rankRewardItems(
  assetData: Pick<AssetDataService, 'findActiveByItemCodes'>,
  ranks: readonly PlayerRankNo[],
): Promise<Map<PlayerRankNo, MongoEntity<AssetData>>> {
  const wanted = ranks
    .map((rank) => ({ rank, code: RANK_UP_ITEMS[rank] }))
    .filter((r): r is { rank: PlayerRankNo; code: string } => !!r.code);
  const out = new Map<PlayerRankNo, MongoEntity<AssetData>>();
  if (!wanted.length) return out;

  const rows = await assetData.findActiveByItemCodes(wanted.map((r) => r.code));
  for (const { rank, code } of wanted) {
    const item = catalogItem(code);
    // A tagged row by its id; an untagged legacy row by its fixed type + asset
    // id (NFR-013 and TTL-013 share asset id 1013, so the type matters too).
    const row =
      rows.find((r) => r.metaData?.itemCode === code) ??
      rows.find(
        (r) =>
          !!item &&
          !r.metaData?.itemCode &&
          r.assetType === item.type &&
          r.assetId === item.assetId,
      );
    if (row) out.set(rank, row);
  }
  return out;
}
