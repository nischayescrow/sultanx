import { PlayerRankDocument } from '../schemas/player-rank.schema';
import { PlayerRankName } from '@/modules/user/schemas/user.schema';

export type PlayerRankDocType = Omit<PlayerRankDocument, 'displayName'> & {
  displayName: string;
};

export interface PlayerRankConfigType {
  rank: PlayerRankName;
  min: number;
  max: number;
}
