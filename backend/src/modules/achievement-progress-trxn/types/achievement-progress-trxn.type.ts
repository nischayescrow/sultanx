import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';

export interface CreateAchievementProgressTrxn {
  userId: string;
  taskKey: AchievementTaskKey | string;
  tier: number;
  requiredAmount: number;
  progressValue: number;
  rewardId: string;
  gameDataTrnxId?: string | null;
  matchId?: string | null;
  unlockedAt: Date;
  acked?: boolean;
}
