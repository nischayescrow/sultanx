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
  createdAt: Date;
}

export type FindByUserMatchPlyDataResDoc = Omit<
  UserMatchHistoryDocs,
  'position' | 'rankXP' | 'dnf_reason'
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
  /** Legal Rule 3: the Captain deleted their account; show the keyed name, no profile. */
  deleted: boolean;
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
  /** BF29: the match ended in a draw (server settle only). */
  isDraw?: boolean;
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

/** One settled row for the profile Statistics / Match History read model (M09). */
export interface ProfileMatchRow {
  matchId: string;
  roomType: RoomType;
  position: number;
  dnfReason: number;
  /**
   * The match ended in a draw (the BF29 settle flag `isDraw`). Player
   * Statistics (BF28): a draw keeps the win streak; a Duel draw is no win.
   */
  isDraw?: boolean;
  /** Voided after (BF69) or before (BF84) it was paid: Match History only. */
  voided?: boolean;
  driftScore: number;
  longestDriftTime: number;
  topSpeed: number;
  rankXP: number;
  coins: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Which rooms a profile query reads: matchmaking only, custom rooms only, or both. */
export type ProfileRoomFilter = 'matchmaking' | 'custom';
