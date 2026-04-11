import { RewardProgressDocument } from '../schemas/reward-progress.schema copy';

export type DailyRewardDoc = {
  id: string;
  day: number;
  reward_type: string;
  amount: number;
  isSpecial: boolean;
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
};
