import { PlayerRankDocument } from '../schemas/player-rank.schema';

export type PlayerRankDocType = Omit<PlayerRankDocument, 'displayName'> & {
  displayName: string;
};
