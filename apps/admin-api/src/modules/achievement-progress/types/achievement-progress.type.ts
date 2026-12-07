import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';
import { AchievementTaskProgress } from '../schemas/achievement-progress.schema';

export interface AchievementTaskProgressType {
  value: number;
  unlockedTiers: number[];
  unlockedAt: Record<string, Date>;
}

export type AchievementTasksMap = Record<
  AchievementTaskKey,
  AchievementTaskProgress | AchievementTaskProgressType
>;

export interface AchievementSeedResult {
  usersProcessed: number;
  created: number;
}
