import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { Types } from 'mongoose';

export interface RankProgressDocType {
  id: string;
  user_id: string | Types.ObjectId;
  prev_rank: PlayerRankNo;
  current_rank: PlayerRankNo;
  changed_at: Date;
  reward_trnx_id: string | Types.ObjectId;
}
