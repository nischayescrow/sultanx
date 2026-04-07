import { LeaderboardDocument } from '../schemas/leaderboard.schema';

export type GlobalLeaderboardDoc = Partial<LeaderboardDocument> & {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  picture?: string;
};

export interface UpdateUserLeaderboardData {
  user_id: string;
  game_mode: string;
  driftScore: number;
  xp: number;
}

export type LeaderBaordResDoc = Partial<LeaderboardDocument> & { id: string };
