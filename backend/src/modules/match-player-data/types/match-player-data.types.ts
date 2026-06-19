import { MatchPlayerDataDocument } from '../schemas/match-players-data.schema';

export interface UserMatchHistoryDocs {
  id: string;
  match_id: string;
  mode_name: string;
  drift_score: number;
  xp: number;
  coins: number;
  play_time: string;
  createdAt: Date;
}

export type PLayerMatchDataType = Partial<MatchPlayerDataDocument> & {
  id: string;
};
