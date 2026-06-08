import { Types } from 'mongoose';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface PlayerLevelDocType {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  reward_id: string;
  reward_name?: string;
  quantity?: number;
  status: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerLevelFullDocType {
  id: string;
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  reward_id: Types.ObjectId;
  reward_name?: string;
  quantity?: number;
  status: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerLevelPayloadType {
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  reward_id: string;
  quantity?: number;
  status: PlayerLevelStatus;
}
