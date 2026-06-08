import { Types } from 'mongoose';
import { PlayerRankStatus } from '../schemas/player-rank.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface PlayerRankDocType {
  id: string;
  rank: number;
  xpToRank: number;
  displayName: LocalizedTextType;
  reward_id: Types.ObjectId;
  status: PlayerRankStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerRankResDocType {
  id: string;
  rank: number;
  xpToRank: number;
  displayName: string;
  reward_id: Types.ObjectId;
  status: PlayerRankStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PlayerRankPayloadType {
  rank: number;
  xpToRank: number;
  displayName: LocalizedTextType;
  reward_id: string;
  status: PlayerRankStatus;
}
