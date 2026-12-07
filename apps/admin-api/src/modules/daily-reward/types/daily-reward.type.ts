import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Types } from 'mongoose';

export interface BumperRewardFullDoc {
  bmpTitleText: LocalizedTextType;
  bmpAmtText: LocalizedTextType;
  bumperRewardIds: string[];
}

export interface RewardDayFullDoc {
  date: Date;
  rewardIds: string[];
  rewardTitleText: LocalizedTextType;
  rewardAmtText: LocalizedTextType;
  bumperReward?: BumperRewardFullDoc;
}

export interface DailyRewardFullDoc {
  id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayFullDoc[];
  createdAt: Date;
  updatedAt: Date;
}

export interface BumperRewardDoc {
  bmpTitleText: string;
  bmpAmtText: string;
  bumperRewardIds: string[];
}

export interface RewardDayDoc {
  date: Date;
  rewardIds: string[];
  rewardTitleText: string;
  rewardAmtText: string;
  bumperReward?: BumperRewardDoc;
}

export interface DailyRewardDoc {
  id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayDoc[];
  createdAt: Date;
  updatedAt: Date;
}

export interface DailyRewardFindAllResType {
  data: DailyRewardDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface BumperRewardPayload {
  bmpTitleText: LocalizedTextType;
  bmpAmtText: LocalizedTextType;
  bumperRewardIds: Types.ObjectId[];
}

export interface RewardDayPayload {
  date: Date;
  rewardIds: Types.ObjectId[];
  bumperReward?: BumperRewardPayload;
  rewardTitleText: LocalizedTextType;
  rewardAmtText: LocalizedTextType;
}

export interface DailyRewardPayload {
  isActive?: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayPayload[];
}

export interface RewardProgressDoc {
  id: string;
  userId: string;
  claimStateMask: number;
  bumperRewardClaimed: boolean;
  currentDay: number;
  lastClaimedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface RewardProgressPayload {
  userId: Types.ObjectId;
  claimStateMask?: number;
  bumperRewardClaimed?: boolean;
  currentDay?: number;
  lastClaimedAt?: Date | null;
}
