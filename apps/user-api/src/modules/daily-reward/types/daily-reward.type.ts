import { RewardDay } from '../schemas/daily-reward.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Types } from 'mongoose';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

export type RewardDoc = {
  _id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string | null;
  rewards: RewardDay[];
  createdAt: Date;
  updatedAt: Date;
};

export interface BumperRewardResDoc {
  bmp_title_text: string;
  bmp_amt_text: string;
  bumper_reward_ids: string[];
}

export interface RewardDayResDoc {
  date: Date;
  reward_ids: string[];
  reward_title_text: string;
  reward_amt_text: string;
  bumper_reward?: BumperRewardResDoc;
}

export type RewardResDoc = {
  _id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string | null;
  rewards: RewardDayResDoc[];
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
  claimedToday: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export interface DailyRewardsInfoType {
  assetType: AssetType;
  assetId: number;
}

export interface UserDailyRewardsType {
  day: number;
  rewards: DailyRewardsInfoType[];
  reward_title_text: string;
  reward_amt_text: string;
  isClaimed: any;
  isCurrentDay: boolean;
}

export type UserDailyBmpRewardsType = Omit<
  UserDailyRewardsType,
  'day' | 'isCurrentDay'
>;

export interface BmpRewardPayloadType {
  bmpTitleText: LocalizedTextType;
  bmpAmtText: LocalizedTextType;
  bumperRewardIds?: Types.ObjectId[];
}

export interface RewardDayPayloadType {
  date: Date;
  rewardIds: string[];
  bumperReward?: BmpRewardPayloadType;
  rewardTitleText: LocalizedTextType;
  rewardAmtText: LocalizedTextType;
}

export interface CreateDailyRewardPayloadDto {
  isActive?: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayPayloadType[];
}

export interface ResolvedCycleAssetsType {
  days: Array<{
    day: number;
    reward_title_text: string;
    reward_amt_text: string;
    rewards: DailyRewardsInfoType[];
  }>;
  bumper: {
    reward_title_text: string;
    reward_amt_text: string;
    rewards: DailyRewardsInfoType[];
  } | null;
}
