import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { RewardDay } from '../schemas/daily-reward.schema';

export type RewardDayDoc = {
  date: Date;
  reward_id: string | null;
};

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
}

export type RewardProgressDoc = {
  id: string;
  user_id: string;
  cycle_id: string;
  claimState: RewardProgressClaimState;
  currentDay: number;
  lastClaimedAt: Date;
  claimedToday: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export interface BmpRewardPayloadType {
  bmp_title_text: LocalizedTextType;
  bmp_amt_text: LocalizedTextType;
  bumper_reward_ids?: string[];
}

export interface RewardDayPayloadType {
  date: Date;
  reward_ids: string[];
  bumper_reward?: BmpRewardPayloadType;
  reward_title_text: LocalizedTextType;
  reward_amt_text: LocalizedTextType;
}

export interface CreateDailyRewardPayloadDto {
  isActive?: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayPayloadType[];
}

export interface BmpRewardResType {
  bmp_title_text: string;
  bmp_amt_text: string;
  bumper_reward_ids?: string[];
}

export interface RewardDayResType {
  date: Date;
  reward_ids: string[];
  bumper_reward?: BmpRewardResType;
  reward_title_text: string;
  reward_amt_text: string;
}

export type DailRewardDocResType = {
  id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string | null;
  rewards: RewardDayResType[];
  createdAt: Date;
  updatedAt: Date;
};
