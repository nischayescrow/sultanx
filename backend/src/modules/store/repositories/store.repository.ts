import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Store, StoreDocument } from '../schemas/store.schema';
import { CreateStoreDto, UpdateStoreDto } from '../dto/store.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { StoreListItemType } from '../types/store.type';
import { GameDataSource } from '@/modules/gameData/schemas/gameData.schema';

@Injectable()
export class StoreRepository {
  constructor(
    @InjectModel(Store.name)
    private storeModel: Model<StoreDocument>,
  ) {}

  async findActive(
    assetType: AssetType,
    lang: Language = Language.ENGLISH,
  ): Promise<StoreListItemType[]> {
    const result = await this.storeModel.aggregate([
      { $match: { isActive: true } },
      {
        $lookup: {
          from: 'gameData',
          localField: 'gameDataId',
          foreignField: '_id',
          as: 'gameData',
        },
      },
      { $unwind: '$gameData' },
      { $match: { 'gameData.source': GameDataSource.STORE_SYSTEM } },
      {
        $lookup: {
          from: 'assetData',
          localField: 'gameData.assetRefId',
          foreignField: '_id',
          as: 'assetData',
        },
      },
      { $unwind: '$assetData' },
      { $match: { 'assetData.assetType': assetType } },
      {
        $project: {
          _id: 0,
          id: '$_id',
          rarity: '$assetData.rarity',
          // assetType: '$assetData.assetType',
          assetId: '$assetData.assetId',
          assetName: `$assetData.assetName.${lang}`,
          description: `$assetData.description.${lang}`,
          quantity: '$gameData.quantity',
          rcPrice: '$rcPrice',
          rgPrice: '$rgPrice',
          isFree: '$isFree',
          isLimited: '$isLimited',
          discountPercent: '$discountPercent',
          sortOrder: '$sortOrder',
        },
      },
      { $sort: { sortOrder: 1, createdAt: 1 } },
    ]);

    return result;
  }
}
