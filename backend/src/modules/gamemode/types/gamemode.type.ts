import { GameModeDocument } from '../schemas/gameMode.schema';

export interface GameModeProj {
  _id: 0 | 1;
  name: 0 | 1;
  identity: 0 | 1;
  purpose: 0 | 1;
  map: 0 | 1;
  players: 0 | 1;
  status: 0 | 1;
  createdAt: 0 | 1;
  updatedAt: 0 | 1;
}

export interface GameModeFindAllResType {
  data: (Partial<GameModeDocument> & { id: string })[];
  total: number;
  page: number;
  limit: number;
}
