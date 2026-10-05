import { Types } from 'mongoose';
import { GameOpenLog } from '../schemas/game-open.schema';

export interface GameOpenLogDoc {
  id: string;
  userId: string;
  openDay: string;
  lastOpenedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export type GameOpenLogFullDoc = GameOpenLogDoc;

export interface GameOpenLogFindAllResType {
  data: GameOpenLogDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface GameOpenLogFindByUserIdResType {
  data: GameOpenLogDoc[];
}

export type GameOpenLogPayload = {
  userId: Types.ObjectId;
  openDay: string;
  lastOpenedAt: Date;
};
