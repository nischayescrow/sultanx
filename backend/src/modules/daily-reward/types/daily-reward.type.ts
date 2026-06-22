import {
  RewardCurrType,
  RewardType,
} from '@/modules/gameData/schemas/gameData.schema';
import { RewardDay } from '../schemas/daily-reward.schema';
import { ItemType } from '@/modules/assetData/schemas/item.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Types } from 'mongoose';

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
  id: string;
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
  reward_type: ItemType | RewardCurrType;
  image_no: number;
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
  bmp_title_text: LocalizedTextType;
  bmp_amt_text: LocalizedTextType;
  bumper_reward_ids?: Types.ObjectId[];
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
