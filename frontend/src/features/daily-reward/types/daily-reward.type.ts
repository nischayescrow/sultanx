export type RewardDay =
  | "day1"
  | "day2"
  | "day3"
  | "day4"
  | "day5"
  | "day6"
  | "day7";

export type EleRewardDay =
  | "day1.day"
  | "day2.day"
  | "day3.day"
  | "day4.day"
  | "day5.day"
  | "day6.day"
  | "day7.day";

export type EleRewardType =
  | "day1.reward_type"
  | "day2.reward_type"
  | "day3.reward_type"
  | "day4.reward_type"
  | "day5.reward_type"
  | "day6.reward_type"
  | "day7.reward_type";

export type EleItemIdType =
  | "day1.item_id"
  | "day2.item_id"
  | "day3.item_id"
  | "day4.item_id"
  | "day5.item_id"
  | "day6.item_id"
  | "day7.item_id";

export type EleAmountType =
  | "day1.amount"
  | "day2.amount"
  | "day3.amount"
  | "day4.amount"
  | "day5.amount"
  | "day6.amount"
  | "day7.amount";

export type EleIsSpecialType =
  | "day1.isSpecial"
  | "day2.isSpecial"
  | "day3.isSpecial"
  | "day4.isSpecial"
  | "day5.isSpecial"
  | "day6.isSpecial"
  | "day7.isSpecial";

export interface CreatedRewardPayload {
  isActive: boolean;
  version: string;
  rewards: {
    day: number;
    reward_type: number;
    item_id: string | null;
    amount: number;
    isSpecial: boolean;
  }[];
}
