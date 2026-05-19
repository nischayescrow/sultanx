import { GameModeDocument } from '../schemas/gameMode.schema';

export interface GameModeDoc {
  id: string;
  name: string;
  identity: string;
  purpose: string;
  map: string;
  players: number;
  status: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface GameModeFindAllResType {
  data: Partial<GameModeDoc>[];
  total: number;
  page: number;
  limit: number;
}
