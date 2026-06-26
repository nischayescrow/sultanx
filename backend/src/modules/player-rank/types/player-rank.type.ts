import { PlayerRankDocument } from '../schemas/player-rank.schema';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

export type PlayerRankDocType = Omit<PlayerRankDocument, 'displayName'> & {
  displayName: string;
};

export interface PlayerRankConfigType {
  rank: PlayerRankNo;
  min: number;
  max: number;
}
