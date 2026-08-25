import {
  MatchPlayerDataDocument,
  RoomType,
} from '../schemas/match-players-data.schema';

// export interface UserMatchHistoryDocs {
//   id: string;
//   match_id: string;
//   mode_name: string;
//   drift_score: number;
//   xp: number;
//   coins: number;
//   play_time: string;
//   createdAt: Date;
// }

export interface UserMatchHistoryDocs {
  id: string;
  position: number;
  drift_score: number;
  xp: number;
  longest_drift_time: number;
  peak_drift_speed: number;
  total_players: number;
  createdAt: Date;
}

export type FindByUserMatchPlyDataResDoc = Omit<
  UserMatchHistoryDocs,
  'total_players' | 'position'
> & {
  position: string;
};

export type PLayerMatchDataType = Partial<MatchPlayerDataDocument> & {
  id: string;
};

export interface MatchDataPayloadType {
  userId: string;
  matchId: string;
  roomType: RoomType;
  isPrivateRoom: boolean;
  isMaster: boolean;
  carId: string;
  position: number;
  stayTop2: boolean;
  photoSnaps: boolean;
  microChlWon: Array<{
    challenge_code: string;
    challenge_position: number;
  }>;
  finished: boolean;
  finishTimeSec: number;
  dnfReason: number;
  xp: number;
  coins: number;
  driftScore: number;
  topSpeed: number;
  longestDriftTime: number;
  highestSingleDriftScore?: number;
  reachedFinal3?: boolean;
  nitroUsage: number;
  crashes: number;
  settled?: boolean;
  settledAt?: Date | null;
}

export interface UserMatchStatsResponse {
  maxGraphHeight: number;
  totalMatches: number;
  totalWins: number;
  winRate: number;
  placeDistribution: Record<number, number>;
}
