import { MatchHistoryDocument } from '../schemas/match-history.schema';

export type MatchHistoryFindbyIdResType = Partial<MatchHistoryDocument> & {
  id: string;
};
