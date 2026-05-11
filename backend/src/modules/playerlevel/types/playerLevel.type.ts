import { Types } from 'mongoose';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';

export interface PlayerLevelDocType {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  reward_id: Types.ObjectId;
  reward_name?: string;
  quantity?: number;
  status: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}
