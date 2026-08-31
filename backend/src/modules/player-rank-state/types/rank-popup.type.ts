import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

/** Rank-up popup for PATCH /match-player-data/update (DriftDual / Eliminate). */
export interface RankProgressPopUp {
  current_rank: PlayerRankNo;
  rank_name: string;
  assetType: AssetType;
  assetId: number;
  assetName: string;
}
