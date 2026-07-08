import {
  MatchHistoryDocument,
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
}
