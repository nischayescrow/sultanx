import { RewardDay } from '../schemas/daily-reward.schema';

export type RewardDayDoc = {
  id: string;
  day: number;
  reward_type: number;
  amount: number;
  isSpecial: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type RewardDoc = {
  id: string;
  isActive: boolean;
  version: string;
  rewards: RewardDay[];
  createdAt: Date;
  updatedAt: Date;
};

export interface RewardProgressClaimState {
  day1: boolean;
  day2: boolean;
  day3: boolean;
  day4: boolean;
  day5: boolean;
  day6: boolean;
  day7: boolean;
}

export type RewardProgressDoc = {
  id: string;
  user_id: string;
  cycle_id: string;
  claimState: RewardProgressClaimState;
  currentDay: number;
  lastClaimedAt: Date;
  streak: number;
  claimedToday: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};
