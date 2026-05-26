import {
  RewardCurrType,
  RewardType,
} from '@/modules/reward/schemas/reward.schema';
import { RewardDay } from '../schemas/daily-reward.schema';
import { ItemType } from '@/modules/reward-item/schemas/reward-item.schema';

export type RewardDoc = {
  id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string | null;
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
  bumper_reward_claimed: boolean;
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

export interface UserDailyRewardsType {
  day: number;
  reward_type: ItemType | RewardCurrType;
  image_no: number;
  amount: number;
  isClaimed: any;
  isCurrentDay: boolean;
}
