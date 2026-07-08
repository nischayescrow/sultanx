import { LeaderboardDocument } from '../schemas/leaderboard.schema';

export type GlobalLeaderboardDoc = Partial<LeaderboardDocument> & {
  id: string;
  first_name: string;
  last_name: string;
  auth_id?: string;
  picture?: string;
};

export interface LeaderBaordResDoc {
  id: string;
  rank: number;
  user_id: string;
  first_name: string;
  last_name: string;
  auth_id: string;
  picture: string;
  avatar_id: number;
  totalDriftScore: number;
  totalXp: number;
  matchesPlayed: number;
  wins: number;
  leaderboardScore: number;
}
