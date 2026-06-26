import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { EquippedBadges, PlayerAsset } from '../schema/player-inventory.schema';

export interface PlayerAssetLocalized {
  assetType: AssetType;
  assetId: number;
  assetName: string;
}

export interface EquippedBadgesType {
  1?: PlayerAsset;
  2?: PlayerAsset;
  3?: PlayerAsset;
}

// export interface EquippedBadgesResType {
//   1: Record<string, string> | null;
//   2: Record<string, string> | null;
//   3: Record<string, string> | null;
// }

export type EquippedBadgesResType = Record<
  string,
  Record<string, string> | null
>;

export interface PlayerInventoryDocType {
  id: string;
  userId: string;
  eqpAvatarFrame: PlayerAssetLocalized | null;
  ownAvatarFrames: PlayerAssetLocalized[];
  eqpCharacter: PlayerAssetLocalized | null;
  ownCharacters: PlayerAssetLocalized[];
  eqpNameFrame: PlayerAssetLocalized | null;
  ownNameFrames: PlayerAssetLocalized[];
  eqpTitle: PlayerAssetLocalized | null;
  ownTitles: PlayerAssetLocalized[];
  eqpBadges: Record<string, Record<string, any> | null>;
  ownBadges: PlayerAssetLocalized[];
  eqpCar: PlayerAssetLocalized | null;
  ownCars: PlayerAssetLocalized[];
  createdAt: Date;
  updatedAt: Date;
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

export interface PlayerInventoryFullDoc {}
