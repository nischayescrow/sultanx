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

  /** Persists a new store document. */
  async create(data: CreateStoreDto): Promise<StoreDocument> {
    const doc = new this.storeModel(data);
    return await doc.save();
  }

  /** Loads a store row by Mongo id; throws when missing. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Store>> {
    const query = this.storeModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('StoreId: ', id);
      throw new NotFoundException('Store item do not found!');
    }

    return findDoc;
  }

  /** Aggregates active store rows with joined GameData and AssetData for client lists. */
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
      {
        $match: {
          'assetData.assetType': assetType,
          // M15: hidden / never-sold catalog items are never listed.
          'assetData.metaData.hidden': { $ne: true },
          'assetData.metaData.neverSold': { $ne: true },
        },
      },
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

  /** Paginated fetch of all store documents. */
  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Store>[]; total: number }> {
    const skip = page * limit;
    const total = await this.storeModel.countDocuments({});

    const query = this.storeModel
      .find({})
      .sort({ sortOrder: 1, createdAt: 1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    return { data, total };
  }

  /** Applies partial updates to a store document. */
  async update(id: string, data: UpdateStoreDto): Promise<StoreDocument> {
    const updated = await this.storeModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating store item.!',
      );
    }

    return updated;
  }

  /** Deletes a store document by id. */
  async delete(id: string): Promise<StoreDocument> {
    const deleted = await this.storeModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting store item.!',
      );
    }

    return deleted;
  }
}
