export interface DailyRewardDoc {
  id: string;
  day: number;
  reward_type: string;
  amount: number;
  isSpecial: false;
  createdAt: Date;
  updatedAt: Date;
}
