import { LocalizedTextType } from '../../localization/types/localized.type';
import { GameModeStatus } from '../schemas/gameMode.schema';

export interface GameModeDoc {
  id: string;
  name: LocalizedTextType;
  identity: string;
  purpose: LocalizedTextType;
  map?: string;
  players: number;
  sessionTime: number;
  status: GameModeStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface GameModeResDoc {
  id: string;
  name: string;
  identity: string;
  purpose: string;
  map?: string;
  players: number;
  sessionTime: number;
  status: GameModeStatus;
  createdAt: Date;
  updatedAt: Date;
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
  sessionTime?: number;
  status?: GameModeStatus;
}
