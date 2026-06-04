import type { LocalizedTextType } from "../../types/common.type";

export interface BmpRewardResType {
  bmp_title_text: LocalizedTextType;
  bmp_amt_text: LocalizedTextType;
  bumper_reward_ids: string[];
}

export interface RewardDayResType {
  date: Date;
  reward_ids: string[];
  bumper_reward?: BmpRewardResType;
  reward_title_text: LocalizedTextType;
  reward_amt_text: LocalizedTextType;
}

export interface DailyRewardDoc {
  isActive?: boolean;
  startDate: Date;
  endDate: Date;
  displayName: string;
  rewards: RewardDayResType[];
}

export interface DailyRewardNewRow {
  date: Date | null;
  reward_ids: string[];
  bumper_reward_ids?: string[];
  reward_title_text: string;
  reward_amt_text: string;
}

export interface DayRewardPlayload {
  date: Date | null;
  reward_ids: string[];
  bumper_reward?: {
    bumper_reward_ids: string[] | undefined;
    bmp_title_text: string | undefined;
    bmp_amt_text: string | undefined;
  };
  reward_title_text: string;
  reward_amt_text: string;
}

export interface DailyRewardPayloadDoc {
  isActive: boolean;
  displayName: string;
  startDate: Date;
  endDate: Date;
  rewards?: DayRewardPlayload[];
}

export interface DayRewardResType {
  date: Date;
  reward_ids: string[];
  bumper_reward?: {
    bumper_reward_ids: string[];
    bmp_title_text: string;
    bmp_amt_text: string;
  };
  reward_title_text: string;
  reward_amt_text: string;
}
