import { Types } from 'mongoose';

export interface AchmDocType {
  id: string;
  name: string;
  game_mode?: Types.ObjectId | string | null;
  requiredTask: string;
  requiredAmount: number;
  reward_id: Types.ObjectId | string;
  reward_name?: string;
  quantity?: number;
  createdAt?: Date;
  updatedAt?: Date;
}
