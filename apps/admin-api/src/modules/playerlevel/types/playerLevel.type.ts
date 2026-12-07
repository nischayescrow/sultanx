import { Types } from 'mongoose';
import { LocalizedTextType } from '../../localization/types/localized.type';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';

export interface PlayerLevelDoc {
  id: string;
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  rewardId: string;
  status: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerLevelResDoc {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  rewardId: string;
  rewardName?: string;
  quantity?: number;
  status: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerLevelFindAllResType {
  data: PlayerLevelResDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface PlayerLevelPayload {
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  rewardId: Types.ObjectId;
  status?: PlayerLevelStatus;
}
