import { LeaderboardDocument } from '../schemas/leaderboard.schema';

export type GlobalLeaderboardDoc = Partial<LeaderboardDocument> & {
  id: string;
  first_name: string;
  last_name: string;
  picture?: string;
};

export interface LeaderBaordResDoc {
  id: string;
  rank: number;
  user_id: string;
  first_name: string;
  last_name: string;
  picture: string;
  avatar_id: number;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  status: number;
  /** Selected period RankXP (daily / weekly / season). */
  rating: number;
  dailyRankXp?: number;
  weeklyRankXp?: number;
  seasonRankXp?: number;
  /** The Captain deleted their account (Legal Rule 3). */
  deleted?: boolean;
}

export interface LeaderboardTableRowDoc {
  playerId: string;
  position: number;
  first_name: string;
  avatar_id: number;
  equipped_avatarFrame: number;
  equipped_nameFrame: number;
  rating: number;
  status: number;
  /** Legal Rule 3: show the keyed "Deleted Captain" string; no profile to open. */
  deleted: boolean;
}

export interface LeaderboardTableUserDoc {
  position: number;
  rating: number;
  position_change: string;
}

export interface LeaderboardTableSeasonDoc {
  name: string;
  endsAt: string;
}

export interface LeaderboardTableResDoc {
  season: LeaderboardTableSeasonDoc;
  user: LeaderboardTableUserDoc | Record<string, never>;
  data: LeaderboardTableRowDoc[];
}
