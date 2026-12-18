import { Types } from 'mongoose';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import type {
  LevelRewardCategory,
  LevelRewardRarity,
} from '@/modules/config/keys/level-rewards.schema';

export interface PlayerLevelDocType {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  rewardId: Types.ObjectId;
  status: PlayerLevelStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AllPlayerLevelDoc {
  levelName: string;
  /** Total LXP to reach this level (100 × N curve; L50 = 122,500). */
  requiredXp: number;
  /** Inventory type of the reward; null where the catalog has none yet. */
  reward_type: AssetType | null;
  /** Item ID of the reward (same as `item_id`). */
  reward_name?: string;
  reward_image_no?: number;
  quantity?: number;
}

/** One row of `GET /playerlevel/findall` (M08: config `level_rewards` + curve). */
export type AllLevelDocType = AllPlayerLevelDoc & {
  level: number;
  lxp_from_previous: number;
  item_id: string;
  /**
   * True while the item is a `<PREFIX>-TBD-L<NN>` stand-in (Open Items #1/#2)
   * or the catalog can't give it yet (BF71): the card says "Coming soon".
   */
  placeholder: boolean;
  category: LevelRewardCategory;
  rarity: LevelRewardRarity;
  set: number;
  star: boolean;
  anchor: boolean;
  milestone: string | null;
  /** RC paid on reaching this level (0 at L1). */
  level_up_rc: number;
  is_max_level: boolean;
};
