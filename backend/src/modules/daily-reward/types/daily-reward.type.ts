import { RewardDay, RewardTypes } from '../schemas/daily-reward.schema';

export type RewardDayDoc = {
  day: number;
  reward_type: number;
  item_id?: string;
  amount: number;
  isSpecial: boolean;
};

export type RewardDoc = {
  id: string;
  isActive: boolean;
  version: string;
  rewards: RewardDay[];
  createdAt: Date;
  updatedAt: Date;
};

export type RewardProgressDoc = {
  id: string;
  user_id: string;
  currentDay: number;
  lastClaimedAt: Date;
  streak: number;
  claimedToday: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export interface RewardSearchDoc {
  id: string;
  isActive: boolean;
  version: string;
  day: number[];
  reward_type: RewardTypes[];
  item_id: string[];
  amount: number[];
  isSpecial: boolean[];
  createdAt: Date;
  updatedAt: Date;
}
