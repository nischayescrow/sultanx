import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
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

  async findAllByType(
    assetType: AssetType,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>[]> {
    const query = this.assetDataModel.find({ assetType });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  async findByTypeAndId(
    assetType: AssetType,
    assetId: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    const query = this.assetDataModel.findOne({ assetType, assetId });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Asset data do not found!', { assetType, assetId });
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
}
