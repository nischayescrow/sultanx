import { GameDataTrxnDocument } from '../schemas/game-data-transaction.schema';

export type GameDataTrxnDocType = Omit<GameDataTrxnDocument, 'id' | '__v'>;
