import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { Types } from 'mongoose';

export interface LevelProgressDoc {
  id: string;
  user_id: string | Types.ObjectId;
  prev_level: number;
  current_level: number;
  changed_at: Date;
  gameData_trnx_id: string | Types.ObjectId;
}

export interface LevelProgressPopUp {
  current_level: number;
  /** Set when the item is in the catalog and was granted to inventory. */
  assetType?: AssetType;
  assetId?: number;
  amt_text: string;
  /** Item ID of the level (M08); a `-TBD-` placeholder until named. */
  item_code?: string;
  /** Level-up RC credited (after the Prosperity Index). */
  rc?: number;
  /** Level 50 reached: LXP stops, 'Max level'. */
  is_max_level?: boolean;
}
