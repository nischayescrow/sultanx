import { Injectable, Logger, NotFoundException } from '@nestjs/common';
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
  private readonly logger = new Logger(AssetDataRepository.name);

  constructor(
    @InjectModel(AssetData.name)
    private assetDataModel: Model<AssetDataDocument>,
  ) {}

  /** Loads one AssetData row by Mongo id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Asset data id is invalid: "${id}"`);
      throw new NotFoundException('Asset data not found!');
    }

    const query = this.assetDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(`Asset data not found for id=${id}`);
      throw new NotFoundException('Asset data not found!');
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

  /** Catalog rows by GDD item id, active or not (M15 catalog fallback). */
  async findByItemCodes(
    itemCodes: readonly string[],
  ): Promise<MongoEntity<AssetData>[]> {
    if (!itemCodes.length) return [];

    return await this.assetDataModel
      .find({ 'metaData.itemCode': { $in: [...new Set(itemCodes)] } })
      .lean();
  }

  /** Active catalog rows by GDD item id (`metaData.itemCode`). */
  async findActiveByItemCodes(
    itemCodes: readonly string[],
  ): Promise<MongoEntity<AssetData>[]> {
    if (!itemCodes.length) return [];

    return await this.assetDataModel
      .find({
        'metaData.itemCode': { $in: [...new Set(itemCodes)] },
        isActive: true,
      })
      .lean();
  }

  /** M26c: the row at a type + asset id (catalog mirror). */
  async findOneByRef(
    assetType: AssetType,
    assetId: number,
  ): Promise<MongoEntity<AssetData> | null> {
    return await this.assetDataModel.findOne({ assetType, assetId }).lean();
  }

  /** M26c: `$set` / `$unset` on a mirror row (ADM-15 edits). */
  async updateMirror(
    id: Types.ObjectId,
    set: Record<string, unknown>,
    unset: string[],
  ): Promise<void> {
    await this.assetDataModel.updateOne(
      { _id: id },
      {
        $set: set,
        ...(unset.length
          ? { $unset: Object.fromEntries(unset.map((k) => [k, 1])) }
          : {}),
      },
    );
  }

  /** M26c: the mirror row of an item added in ADM-15b. */
  async insertMirror(doc: Partial<AssetData>): Promise<string> {
    const created = await this.assetDataModel.create(doc);
    return String(created._id);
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
