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
  assetType: AssetType;
  assetId: number;
  amt_text: string;
}
