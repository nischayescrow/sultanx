import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import { removeUndefined } from '../../../utils/helperFunctions';
import {
  AssetData,
  AssetDataDocument,
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../schemas/assetData.schema';
import { AssetDataPayload } from '../types/assetData.type';

interface AssetDataListResult {
  data: MongoEntity<AssetData>[];
  total: number;
}

export interface AssetDataSearchFilters {
  text?: string;
  assetType?: AssetType;
  currencyType?: CurrencyType;
  rarity?: AssetRarity;
  isActive?: boolean;
}

@Injectable()
export class AssetDataRepository {
  constructor(
    @InjectModel(AssetData.name)
    private readonly assetDataModel: Model<AssetDataDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid asset data id!');
    }

    const query = this.assetDataModel.findById(id);
    if (projection) query.select(projection);

    const asset = await query.lean();
    if (!asset) throwNotFoundException('Asset data not found!', id);

    return asset;
  }

  async findByTypeAndId(
    assetType: AssetType,
    assetId: number,
  ): Promise<MongoEntity<AssetData> | null> {
    return this.assetDataModel.findOne({ assetType, assetId }).lean();
  }

  async findIdsByFilters(filters: {
    assetType?: AssetType;
    rarity?: AssetRarity;
  }): Promise<string[]> {
    const query: Record<string, unknown> = {};
    if (filters.assetType !== undefined) query.assetType = filters.assetType;
    if (filters.rarity !== undefined) query.rarity = filters.rarity;

    const assets = await this.assetDataModel.find(query).select('_id').lean();
    return assets.map((asset) => String(asset._id));
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<AssetDataListResult> {
    const query = this.assetDataModel.find({});
    if (!all) query.limit(limit).skip(page * limit);

    const [data, total] = await Promise.all([
      query.sort({ createdAt: -1 }).lean(),
      this.assetDataModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    filters: AssetDataSearchFilters = {},
    limit = 10,
    page = 0,
  ): Promise<AssetDataListResult> {
    const and: Record<string, unknown>[] = [];
    const text = filters.text?.trim();

    if (text) {
      const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const or: Record<string, unknown>[] = [
        { 'assetName.en': { $regex: escapedText, $options: 'i' } },
        { assetType: { $regex: escapedText, $options: 'i' } },
      ];

      if (isValidObjectId(text)) or.push({ _id: new Types.ObjectId(text) });
      const numericText = Number(text);
      if (Number.isInteger(numericText)) or.push({ assetId: numericText });

      and.push({ $or: or });
    }

    if (filters.assetType !== undefined) {
      and.push({ assetType: filters.assetType });
    }
    if (filters.currencyType !== undefined) {
      and.push({ currencyType: filters.currencyType });
    }
    if (filters.rarity !== undefined) {
      and.push({ rarity: filters.rarity });
    }
    if (filters.isActive !== undefined) {
      and.push({ isActive: filters.isActive });
    }

    const filter = and.length ? { $and: and } : {};
    const query = this.assetDataModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(page * limit);

    const [data, total] = await Promise.all([
      query.lean(),
      this.assetDataModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async create(data: AssetDataPayload): Promise<AssetDataDocument> {
    try {
      return await new this.assetDataModel(data).save();
    } catch (error: any) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async update(
    id: string,
    data: Partial<AssetDataPayload>,
  ): Promise<MongoEntity<AssetData>> {
    try {
      const update: Record<string, unknown> = {
        $set: removeUndefined(data),
      };
      const unset: Record<string, 1> = {};

      if (
        data.assetType !== undefined &&
        data.assetType !== AssetType.CURRENCY
      ) {
        unset.currencyType = 1;
      }

      if (Object.keys(unset).length > 0) {
        update.$unset = unset;
      }

      const asset = await this.assetDataModel
        .findByIdAndUpdate(id, update, {
          returnDocument: 'after',
          runValidators: true,
        })
        .lean();

      if (!asset) throwNotFoundException('Asset data not found!', id);
      return asset;
    } catch (error: any) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<MongoEntity<AssetData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid asset data id!');
    }

    const asset = await this.assetDataModel.findByIdAndDelete(id).lean();
    if (!asset) throwNotFoundException('Asset data not found!', id);

    return asset;
  }

  private handleDuplicate(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new BadRequestException(
        'An asset with this asset type and asset id already exists!',
      );
    }
  }
}
