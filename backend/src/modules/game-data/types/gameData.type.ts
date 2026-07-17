import { Types } from 'mongoose';
import {
  AssetDataDoc,
  AssetDataFullDoc,
} from '../../asset-data/types/assetData.type';
import { GameDataSource } from '../schemas/gameData.schema';

export interface GameMetaDataPayload {
  carRefId?: Types.ObjectId;
  carAssetRefId?: Types.ObjectId;
  decalAssetIds?: Types.ObjectId[];
}

export interface GameDataPayload {
  source: GameDataSource;
  assetRefId: Types.ObjectId;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date | null;
  metaData: GameMetaDataPayload;
  isActive: boolean;
}

export interface GameDataFullDoc extends Omit<
  GameDataPayload,
  'assetRefId' | 'metaData'
> {
  id: string;
  assetRefId: string;
  assetData: AssetDataFullDoc;
  metaData: {
    carRefId?: string;
    carAssetRefId?: string;
    decalAssetIds?: string[];
  };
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
