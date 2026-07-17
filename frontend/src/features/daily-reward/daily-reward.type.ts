import type { LocalizedTextType } from "../../types/common.type";

export interface BumperRewardDoc {
  bmpTitleText: string;
  bmpAmtText: string;
  bumperRewardIds: string[];
}

export interface BumperRewardFullDoc {
  bmpTitleText: LocalizedTextType;
  bmpAmtText: LocalizedTextType;
  bumperRewardIds: string[];
}

export interface RewardDayDoc {
  date: Date;
  rewardIds: string[];
  rewardTitleText: string;
  rewardAmtText: string;
  bumperReward?: BumperRewardDoc;
}

export interface RewardDayFullDoc {
  date: Date;
  rewardIds: string[];
  rewardTitleText: LocalizedTextType;
  rewardAmtText: LocalizedTextType;
  bumperReward?: BumperRewardFullDoc;
}

/** English-only list/search row */
export interface DailyRewardDoc {
  id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayDoc[];
  createdAt?: Date;
  updatedAt?: Date;
}

/** Localized find/:id document */
export interface DailyRewardFullDoc {
  id: string;
  isActive: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayFullDoc[];
  createdAt?: Date;
  updatedAt?: Date;
}

/** Form row shape when adding a day in edit mode */
export interface DailyRewardNewRow {
  date: Date | null;
  rewardIds: string[];
  rewardTitleText: string;
  rewardAmtText: string;
  bumperReward?: {
    bumperRewardIds: string[];
    bmpTitleText: string;
    bmpAmtText: string;
  };
}

/** Unwrapped form day after loading find/:id */
export interface DayRewardFormType {
  date: Date;
  rewardIds: string[];
  rewardTitleText: string;
  rewardAmtText: string;
  bumperReward?: {
    bumperRewardIds: string[];
    bmpTitleText: string;
    bmpAmtText: string;
  };
}
