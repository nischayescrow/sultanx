import { Leaderboard } from '../schemas/leaderboard.schema';
import { MongoEntity } from '@/types/common.type';

export type GlobalLeaderboardDoc = {
  id: string;
  rank: number;
  userId: string;
  firstName: string;
  lastName: string;
  picture?: string;
  avatarId?: number;
  totalDriftScore: number;
  totalXp: number;
  matchesPlayed: number;
  wins: number;
  leaderboardScore: number;
};

export interface LeaderboardFullDoc {
  id: string;
  userId: string;
  gameMode: string | null;
  period: number;
  totalDriftScore: number;
  totalXp: number;
  matchesPlayed: number;
  wins: number;
  leaderboardScore: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface LeaderboardListDoc {
  id: string;
  userId: string;
  userName: string;
  gameMode: string | null;
  gameModeName: string | null;
  period: number;
  totalDriftScore: number;
  totalXp: number;
  matchesPlayed: number;
  wins: number;
  leaderboardScore: number;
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
  | 'userId'
  | 'gameMode'
  | 'period'
  | 'totalDriftScore'
  | 'totalXp'
  | 'matchesPlayed'
  | 'wins'
  | 'leaderboardScore'
>;

export type LeaderboardMongoEntity = MongoEntity<Leaderboard>;
