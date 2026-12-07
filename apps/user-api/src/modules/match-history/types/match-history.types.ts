import {
  MatchHistoryDocument,
  MatchLobbyScoreboardPlayer,
  MatchStatus,
} from '../schemas/match-history.schema';

export type MatchHistoryFindbyIdResType = Partial<MatchHistoryDocument> & {
  id: string;
};

export interface MatchHistoryPayload {
  roomId: string;
  gameMode: string;
  status?: MatchStatus;
  startedAt: Date;
  endedAt?: Date;
  scoreboard?: MatchLobbyScoreboardRow[];
}

export type MatchLobbyScoreboardRow = Pick<
  MatchLobbyScoreboardPlayer,
  | 'player_name'
  | 'playerId'
  | 'drift_score'
  | 'peak_drift_speed'
  | 'longest_drift_time'
  | 'equipped_avatar'
  | 'equipped_avatarFrame'
>;
