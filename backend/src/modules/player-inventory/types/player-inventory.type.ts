import { ItemType } from '@/modules/assetData/schemas/item.schema';
import {
  EquippedBadges,
  PlayerAsset,
  PlayerInventoryDocument,
  TrxnType,
} from '../schema/player-inventory.schema';
import { Types } from 'mongoose';
import { PlayerRank } from '@/modules/user/schemas/user.schema';
import { RewardCurrType } from '@/modules/gameData/schemas/gameData.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface EquippedBadgesType {
  1?: PlayerAsset;
  2?: PlayerAsset;
  3?: PlayerAsset;
}

export interface EquippedBadgesResType {
  1?: Record<number, Record<number, string>>;
  2?: Record<number, Record<number, string>>;
  3?: Record<number, Record<number, string>>;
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

export type PlayerEquippedAssets = {
  equipped_avatarFrame: PlayerAsset | null;
  equipped_character: PlayerAsset | null;
  equipped_nameFrame: PlayerAsset | null;
  equipped_title: PlayerAsset | null;
  equipped_badges: EquippedBadges | null;
};

export interface PlayerAssetResType {
  trxn_id: Types.ObjectId;
  trxn_type: TrxnType;
  asset_no: number;
  asset_name: LocalizedTextType;
}

export interface PlayerInvetoryByUser {
  equipped_avatarFrame: number | null;
  owned_avatarFrame: number[] | [];
  equipped_character: number | null;
  owned_character: number[] | [];
  equipped_nameFrame: number | null;
  owned_nameFrame: number[] | [];
  equipped_title: Record<number, string> | null;
  owned_titles: Record<number, string>[] | [];
  equipped_badges: EquippedBadgesResType | null;
  owned_badges: Record<number, string>[] | [];
}

export interface PlayerEquipeInvetory {
  equipped_avatarFrame: number | null;
  equipped_character: number | null;
  equipped_nameFrame: number | null;
  equipped_title: Record<number, string> | null;
  equipped_badges: EquippedBadgesResType | null;
}

export type PlayerInventoryFullDoc = Omit<
  PlayerInventoryDocument,
  'id' | '__v'
>;
