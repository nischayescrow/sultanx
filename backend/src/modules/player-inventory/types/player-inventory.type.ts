import {
  EquippedBadges,
  PlayerAsset,
  PlayerInventoryDocument,
  TrxnType,
} from '../schema/player-inventory.schema';
import { Types } from 'mongoose';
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
  userId: string;
  eqpAvatarFrame: PlayerAsset | null;
  ownAvatarFrames: PlayerAsset[];
  eqpCharacter: PlayerAsset | null;
  ownCharacters: PlayerAsset[];
  eqpNameFrame: PlayerAsset | null;
  ownNameFrames: PlayerAsset[];
  eqpTitle: PlayerAsset | null;
  ownTitles: PlayerAsset[];
  eqpBadges: EquippedBadges | null;
  ownBadges: PlayerAsset[];
  eqpCar: PlayerAsset | null;
  ownCars: PlayerAsset[];
  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerAssets = Omit<
  PlayerInventoryDocType,
  'id' | 'userId' | 'createAt' | 'updatedAt'
>;

export type PlayerEquippedAssets = {
  eqpAvatarFrame: PlayerAsset | null;
  eqpCharacter: PlayerAsset | null;
  eqpNameFrame: PlayerAsset | null;
  eqpTitle: PlayerAsset | null;
  eqpBadges: EquippedBadges | null;
};

export interface PlayerAssetResType {
  trxn_id: Types.ObjectId;
  trxn_type: TrxnType;
  assetId: number;
  assetName: LocalizedTextType;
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
  equipped_car: number | null;
  owned_cars: number[] | [];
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
