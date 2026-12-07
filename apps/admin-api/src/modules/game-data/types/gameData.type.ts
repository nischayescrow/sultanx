import { Types } from 'mongoose';
import {
  AssetDataDoc,
  AssetDataFullDoc,
} from '../../asset-data/types/assetData.type';
import { GameDataSource } from '../schemas/gameData.schema';

export interface GameDataComboItemPayload {
  assetRefId: Types.ObjectId;
  quantity: number;
}

export interface GameDataComboItemDoc {
  assetRefId: string;
  quantity: number;
}

export interface GameDataPayload {
  source: GameDataSource;
  assetRefId: Types.ObjectId;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date | null;
  metaData: Record<string, never>;
  comboItems?: GameDataComboItemPayload[];
  isActive: boolean;
}

export interface GameDataFullDoc extends Omit<
  GameDataPayload,
  'assetRefId' | 'metaData' | 'comboItems'
> {
  id: string;
  assetRefId: string;
  assetData: AssetDataFullDoc;
  metaData: Record<string, never>;
  comboItems?: GameDataComboItemDoc[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GameDataDoc extends Omit<GameDataFullDoc, 'assetData'> {
  assetData: AssetDataDoc;
  assetName: string;
}

export interface GameDataFindAllResType {
  data: GameDataDoc[];
  total: number;
  page: number;
  limit: number;
}
