import { ItemType } from '@/modules/item/schemas/item.schema';
import {
  EquippedBadges,
  PlayerAsset,
  PlayerInventoryDocument,
  TrxnType,
} from '../schema/player-inventory.schema';
import { Types } from 'mongoose';
import { PlayerRank } from '@/modules/user/schemas/user.schema';
import { RewardCurrType } from '@/modules/reward/schemas/reward.schema';

export interface EquippedBadgesType {
  1?: PlayerAsset;
  2?: PlayerAsset;
  3?: PlayerAsset;
}

export interface EquippedBadgesResType {
  1?: number;
  2?: number;
  3?: number;
}

export interface PlayerInventoryDocType {
  id: string;
  user_id: string;
  equipped_avatarFrame: PlayerAsset | null;
  owned_avatarFrame: PlayerAsset[];
  equipped_character: PlayerAsset | null;
  owned_character: PlayerAsset[];
  equipped_nameFrame: PlayerAsset | null;
  owned_nameFrame: PlayerAsset[];
  equipped_title: PlayerAsset | null;
  owned_titles: PlayerAsset[];
  equipped_badges: EquippedBadges | null;
  owned_badges: PlayerAsset[];
  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerAssets = Omit<
  PlayerInventoryDocType,
  'id' | 'user_id' | 'createAt' | 'updatedAt'
>;

export interface PlayerAssetResType {
  trxn_id: Types.ObjectId;
  trxn_type: TrxnType;
  asset_no: number;
}

export interface PlayerInvetoryByUser {
  equipped_avatarFrame: number | null;
  owned_avatarFrame: number[] | [];
  equipped_character: number | null;
  owned_character: number[] | [];
  equipped_nameFrame: number | null;
  owned_nameFrame: number[] | [];
  equipped_title: number | null;
  owned_titles: number[] | [];
  equipped_badges: EquippedBadgesResType | null;
  owned_badges: number[] | [];
}

export type PlayerInventoryFullDoc = Omit<
  PlayerInventoryDocument,
  'id' | '__v'
>;
