import { Leaderboard } from '../schemas/leaderboard.schema';
import { MongoEntity } from '@/types/common.type';

export type GlobalLeaderboardDoc = {
  id: string;
  rank: number;
  userId: string;
  firstName: string;
  lastName: string;
  picture?: string;
  dailyRankXp: number;
  weeklyRankXp: number;
  seasonRankXp: number;
  rankXp: number;
};

export interface LeaderboardFullDoc {
  id: string;
  userId: string;
  gameMode: string;
  dailyRankXp: number;
  weeklyRankXp: number;
  seasonRankXp: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface LeaderboardListDoc {
  id: string;
  userId: string;
  userName: string;
  gameMode: string;
  gameModeName: string | null;
  dailyRankXp: number;
  weeklyRankXp: number;
  seasonRankXp: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface LeaderboardFindAllResType {
  data: LeaderboardListDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface LeaderboardSeedResult {
  usersProcessed: number;
  gameModesProcessed: number;
  upserted: number;
}

export type LeaderBaordResDoc = LeaderboardFullDoc;

export type LeaderboardPayload = Pick<
  Leaderboard,
  'userId' | 'gameMode' | 'dailyRankXp' | 'weeklyRankXp' | 'seasonRankXp'
>;

export type LeaderboardMongoEntity = MongoEntity<Leaderboard>;
