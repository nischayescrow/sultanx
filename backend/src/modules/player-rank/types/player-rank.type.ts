import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Types } from 'mongoose';
import { PlayerRankStatus } from '../schemas/player-rank.schema';

export interface PlayerRankFullDoc {
  id: string;
  rank: number;
  xpToRank: number;
  displayName: LocalizedTextType;
  rewardId: Types.ObjectId | string;
  rewardName?: LocalizedTextType;
  quantity?: number;
  status: PlayerRankStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerRankResDoc {
  id: string;
  rank: number;
  xpToRank: number;
  displayName: string;
  rewardId: Types.ObjectId | string;
  rewardName?: string;
  quantity?: number;
  status: PlayerRankStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerRankFindAllResType {
  data: PlayerRankResDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface PlayerRankPayload {
  rank: number;
  xpToRank: number;
  displayName: LocalizedTextType;
  rewardId: string;
  status: PlayerRankStatus;
}
