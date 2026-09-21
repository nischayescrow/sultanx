import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AssetData,
  AssetDataDocument,
  AssetType,
} from '../schemas/assetData.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class AssetDataRepository {
  constructor(
    @InjectModel(AssetData.name)
    private assetDataModel: Model<AssetDataDocument>,
  ) {}

  /** Loads one AssetData row by Mongo id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    const query = this.assetDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Asset data do not found!', id);
      throw new NotFoundException('Asset data do not found!');
    }

    return findDoc;
  }

  /** Bulk load by type + assetId list (missing ids are simply absent from the result). */
  async findByTypeAndIds(
    assetType: AssetType,
    assetIds: number[],
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>[]> {
    if (!assetIds.length) return [];

    const query = this.assetDataModel.find({
      assetType,
      assetId: { $in: [...new Set(assetIds)] },
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Bulk load by Mongo _id; missing ids are simply absent from the result. */
  async findByIds(
    ids: string[],
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>[]> {
    if (!ids.length) return [];

    const objectIds = [
      ...new Set(ids.filter((id) => Types.ObjectId.isValid(id))),
    ].map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return [];

    const query = this.assetDataModel.find({ _id: { $in: objectIds } });
    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Returns every AssetData document of the given type. */
  async findByType(
    assetType: AssetType,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>[]> {
    const query = this.assetDataModel.find({ assetType });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }
}
