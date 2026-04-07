import { GameModeDocument } from '../schemas/gameMode.schema';

export interface GameModeFindAllResType {
  data: (Partial<GameModeDocument> & { id: string })[];
  total: number;
  page: number;
  limit: number;
}
