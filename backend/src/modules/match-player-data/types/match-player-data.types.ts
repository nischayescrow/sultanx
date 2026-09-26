import {
  MatchPlayerDataDocument,
  RoomType,
} from '../schemas/match-players-data.schema';

export interface UserMatchHistoryDocs {
  id: string;
  match_id: string;
  position: number;
  dnf_reason: number;
  drift_score: number;
  xp: number;
  rankXP: number;
  longest_drift_time: number;
  peak_drift_speed: number;
  total_players: number;
  createdAt: Date;
}

export type FindByUserMatchPlyDataResDoc = Omit<
  UserMatchHistoryDocs,
  'total_players' | 'position' | 'rankXP' | 'dnf_reason'
> & {
  position: string;
};

export type MatchScoreboardStatus = 'WIN' | 'LOSS' | 'ELIMINATED' | '';

export type MatchScoreboardPlayerDoc = {
  position: number;
  playerId: string;
  first_name: string;
  equipped_avatar: number;
  equipped_avatarFrame: number;
  longest_drift_time: number;
  peak_drift_speed: number;
  drift_score: number;
  /** Subject only: localized WIN / LOSS / ELIMINATED (or ""); others always "". */
  status: string;
};

export type MatchScoreboardAggDoc = {
  userId: string;
  playerId: string;
  position: number;
  dnfReason: number;
  driftScore: number;
  topSpeed: number;
  longestDriftTime: number;
  first_name: string;
  equipped_avatar: number;
  equipped_avatarFrame: number;
};

export type PLayerMatchDataType = Partial<MatchPlayerDataDocument> & {
  id: string;
};

export interface MatchDataPayloadType {
  userId: string;
  matchId: string;
  roomType: RoomType;
  isPrivateRoom: boolean;
  position: number;
  stayTop2: boolean;
  photoSnaps: boolean;
  microChlWon: Array<{
    challenge_code: string;
    challenge_position: number;
  }>;
  finishTimeSec: number;
  dnfReason: number;
  xp: number;
  coins: number;
  rankXP: number;
  driftScore: number;
  topSpeed: number;
  longestDriftTime: number;
  highestSingleDriftScore?: number;
  reachedFinal3?: boolean;
  settled?: boolean;
  settledAt?: Date | null;
  /** True for FreeToPlay multi-row joins; false for competitive unique constraint. */
  multiAttempt?: boolean;
}

export interface UserMatchStatsResponse {
  maxGraphHeight: number;
  totalMatches: number;
  totalWins: number;
  winRate: number;
  placeDistribution: Record<number, number>;
}

export type PlayerBoardDataRes = {
  player_name: string;
  playerId: string;
  drift_score: number;
  peak_drift_speed: number;
  longest_drift_time: number;
  equipped_avatar: number;
  equipped_avatarFrame: number;
};

export type ValidatePlayersBoardDataRes = {
  players: PlayerBoardDataRes[];
};
