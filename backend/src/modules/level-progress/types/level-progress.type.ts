import { Types } from 'mongoose';

export interface LevelProgressDoc {
  id: string;
  user_id: string | Types.ObjectId;
  prev_level: number;
  current_level: number;
  changed_at: Date;
  reward_trnx_id: string | Types.ObjectId;
}
