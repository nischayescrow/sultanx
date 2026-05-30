import { ItemType } from '@/modules/item/schemas/item.schema';
import {
  PlayerAsset,
  PlayerInventoryDocument,
  TrxnType,
} from '../schema/player-inventory.schema';
import { RewardCurrType } from '@/modules/reward/schemas/reward.schema';
import { Types } from 'mongoose';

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
  equipped_badges: PlayerAsset[];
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
  equipped_avatarFrame: number;
  owned_avatarFrame: number[] | [];
  equipped_character: number;
  owned_character: number[] | [];
  equipped_nameFrame: number;
  owned_nameFrame: number[] | [];
  equipped_title: number;
  owned_titles: number[] | [];
  equipped_badges: number;
  owned_badges: number[] | [];
}

export type PlayerInventoryFullDoc = Omit<
  PlayerInventoryDocument,
  'id' | '__v'
>;
