import { ItemType } from '@/modules/assetData/schemas/item.schema';
import { RewardCurrType } from '@/modules/gameData/schemas/gameData.schema';
import { Types } from 'mongoose';

export interface LevelProgressDoc {
  id: string;
  user_id: string | Types.ObjectId;
  prev_level: number;
  current_level: number;
  changed_at: Date;
  reward_trnx_id: string | Types.ObjectId;
}

export interface LevelProgressPopUp {
  current_level: number;
  reward_type: ItemType | RewardCurrType;
  image_no: number;
  amt_text: string;
}
