import { ItemType } from '@/modules/item/schemas/item.schema';
import {
  PlayerAsset,
  PlayerInventoryDocument,
} from '../schema/player-inventory.schema';
import { RewardCurrType } from '@/modules/reward/schemas/reward.schema';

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
  trxn_id: string;
  trxn_type: ItemType | RewardCurrType;
  asset_no: number;
}

export interface PlayerInvetoryByUser {
  equipped_avatarFrame: PlayerAssetResType | null;
  owned_avatarFrame: PlayerAssetResType[] | [];
  equipped_character: PlayerAssetResType | null;
  owned_character: PlayerAssetResType[] | [];
  equipped_nameFrame: PlayerAssetResType | null;
  owned_nameFrame: PlayerAssetResType[] | [];
  equipped_title: PlayerAssetResType | null;
  owned_titles: PlayerAssetResType[] | [];
  equipped_badges: PlayerAssetResType | null;
  owned_badges: PlayerAssetResType[] | [];
}

export type PlayerInventoryFullDoc = Omit<
  PlayerInventoryDocument,
  'id' | '__v'
>;
