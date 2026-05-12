import { Types } from 'mongoose';
import { PlayerRankStatus } from '../schemas/player-rank.schema';

export interface PlayerRankDocType {
  id: string;
  rank: number;
  xpToRank: number;
  displayName: string;
  reward_id: Types.ObjectId;
  status: PlayerRankStatus;
  createdAt?: Date;
  updatedAt?: Date;
}
