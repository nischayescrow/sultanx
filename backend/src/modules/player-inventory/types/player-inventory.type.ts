import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { EquippedBadges, PlayerAsset } from '../schema/player-inventory.schema';
import { GameMetaData } from '@/modules/gameData/schemas/gameData.schema';

export interface PlayerAssetLocalized {
  assetType: AssetType;
  assetId: number;
  assetName?: string;
}

export interface PlayerCarData {
  assetId: number;
  eqpDecals: number[];
  eqpRims: number;
  eqpCarSkins: number;
}

export interface PlayerCarSkinData {
  carAssetId: number;
  assetId: number;
}

export interface EquippedBadgesType {
  1?: PlayerAsset;
  2?: PlayerAsset;
  3?: PlayerAsset;
}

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
  ownDecals: PlayerAssetLocalized[];
  ownRims: PlayerAssetLocalized[];
  ownCarSkins: PlayerAssetLocalized[];
  createdAt: Date;
  updatedAt: Date;
}

export type PlayerAssets = Omit<
  PlayerInventoryDocType,
  'id' | 'userId' | 'createAt' | 'updatedAt'
>;

export interface PlayerInvetoryByUser {
  equipped_avatarFrame: number | null;
  owned_avatarFrame: number[];
  equipped_character: number | null;
  owned_character: number[];
  equipped_nameFrame: number | null;
  owned_nameFrame: number[];
  equipped_title: Record<number, string> | null;
  owned_titles: Record<number, string>[];
  equipped_badges: EquippedBadgesResType | null;
  owned_badges: Record<number, string>[];
  equipped_car: PlayerCarData | null;
  owned_cars: PlayerCarData[];
  ownDecals: number[];
  ownRims: number[];
  ownCarSkins: PlayerCarSkinData[];
}

export interface PlayerInventoryFullDoc {}
