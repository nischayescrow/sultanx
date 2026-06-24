import { Types } from 'mongoose';

export interface AchmDocType {
  _id: string;
  name: string;
  game_mode: Types.ObjectId | string;
  requiredTask: string;
  requiredAmount: number;
  reward_id: Types.ObjectId | string;
  createdAt?: Date;
  updatedAt?: Date;
}
