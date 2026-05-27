export interface DailyRewardDoc {
  id: string;
  day: number;
  reward_type: string;
  amount: number;
  isSpecial: false;
  createdAt: Date;
  updatedAt: Date;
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
