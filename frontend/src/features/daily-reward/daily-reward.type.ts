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
}
