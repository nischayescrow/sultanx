import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { MongoEntity } from '@/types/common.type';
import { GameMode } from '../schemas/gameMode.schema';

export interface GameModeDoc {
  id: string;
  name: LocalizedTextType;
  identity: string;
  purpose: LocalizedTextType;
  map: string;
  players: number;
  status: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface GameModeResDoc {
  id: string;
  name: string;
  identity: string;
  purpose: string;
  map: string;
  players: number;
  status?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GameModeFindAllResType {
  data: Partial<GameModeResDoc>[];
  total: number;
  page: number;
  limit: number;
}
