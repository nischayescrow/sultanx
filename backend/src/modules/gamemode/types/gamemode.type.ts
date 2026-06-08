import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { GameModeDocument, GameModeStatus } from '../schemas/gameMode.schema';

export type GameModeDoc = Partial<GameModeDocument> & { id: string };

export interface GameModeResDoc {
  id: string;
  name: string;
  identity: string;
  purpose: string;
  map: string;
  players: number;
  status: GameModeStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GameModeFindAllResType {
  data: GameModeResDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface GameModePayload {
  name: LocalizedTextType;
  identity: string;
  purpose: LocalizedTextType;
  map?: string;
  players: number;
  status?: GameModeStatus;
}
