import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, PipelineStage, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import { removeUndefined } from '../../../utils/helperFunctions';
import { Store, StoreDocument } from '../schemas/store.schema';
import { StorePayload } from '../types/store.type';

interface StoreListResult {
  data: Array<
    MongoEntity<Store> & {
      assetName?: string;
      assetType?: string;
      assetId?: number;
    }
  >;
  total: number;
}

@Injectable()
export class StoreRepository {
  constructor(
    @InjectModel(Store.name)
    private readonly storeModel: Model<StoreDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Store>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid store id!');
    }

    const query = this.storeModel.findById(id);
    if (projection) query.select(projection);

    const store = await query.lean();
    if (!store) throwNotFoundException('Store item not found!', id);

    return store;
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<StoreListResult> {
    const pipeline = this.buildListPipeline();

    if (!all) {
      pipeline.push({ $skip: page * limit }, { $limit: limit });
    }

    const [data, totalResult] = await Promise.all([
      this.storeModel.aggregate(pipeline),
      this.storeModel.countDocuments({}),
    ]);

    return { data, total: totalResult };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<StoreListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchOr: Record<string, unknown>[] = [
      { assetName: { $regex: escapedText, $options: 'i' } },
      { assetType: { $regex: escapedText, $options: 'i' } },
    ];

    if (isValidObjectId(text)) {
      matchOr.push({ _id: new Types.ObjectId(text) });
      matchOr.push({ gameDataId: new Types.ObjectId(text) });
    }

    const numericText = Number(text);
    if (Number.isInteger(numericText)) {
      matchOr.push({ assetId: numericText });
    }

    const pipeline = this.buildListPipeline();
    pipeline.push({ $match: { $or: matchOr } });

    const countPipeline = [...pipeline, { $count: 'total' }];
    pipeline.push({ $skip: page * limit }, { $limit: limit });

    const [data, totalResult] = await Promise.all([
      this.storeModel.aggregate(pipeline),
      this.storeModel.aggregate(countPipeline),
    ]);

    return { data, total: totalResult[0]?.total ?? 0 };
  }

  async create(data: StorePayload): Promise<StoreDocument> {
    return await new this.storeModel(data).save();
  }

  async update(
    id: string,
    data: Partial<StorePayload>,
  ): Promise<MongoEntity<Store>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid store id!');
    }

    const store = await this.storeModel
      .findByIdAndUpdate(
        id,
        { $set: removeUndefined(data) },
        { returnDocument: 'after', runValidators: true },
      )
      .lean();

    if (!store) throwNotFoundException('Store item not found!', id);
    return store;
  }

  async deleteById(id: string): Promise<MongoEntity<Store>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid store id!');
    }

    const store = await this.storeModel.findByIdAndDelete(id).lean();
    if (!store) throwNotFoundException('Store item not found!', id);

    return store;
  }

  async existsActiveByGameDataId(gameDataId: string): Promise<boolean> {
    if (!isValidObjectId(gameDataId)) return false;
    return Boolean(
      await this.storeModel.exists({
        gameDataId: new Types.ObjectId(gameDataId),
        isActive: true,
      }),
    );
  }

  async existsByGameDataId(gameDataId: string): Promise<boolean> {
    if (!isValidObjectId(gameDataId)) return false;
    return Boolean(
      await this.storeModel.exists({
        gameDataId: new Types.ObjectId(gameDataId),
      }),
    );
  }

  private buildListPipeline(): PipelineStage[] {
    return [
      { $sort: { sortOrder: 1, createdAt: 1 } },
      {
        $lookup: {
          from: 'gameData',
          localField: 'gameDataId',
          foreignField: '_id',
          as: 'gameData',
        },
      },
      { $unwind: { path: '$gameData', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'assetData',
          localField: 'gameData.assetRefId',
          foreignField: '_id',
          as: 'assetData',
        },
      },
      { $unwind: { path: '$assetData', preserveNullAndEmptyArrays: true } },
      {
        $addFields: {
          assetName: '$assetData.assetName.en',
          assetType: '$assetData.assetType',
          assetId: '$assetData.assetId',
        },
      },
    ];
  }
}
