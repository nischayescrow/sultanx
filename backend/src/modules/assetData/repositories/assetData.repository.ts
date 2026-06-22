import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AssetData, AssetDataDocument } from '../schemas/assetData.schema';

@Injectable()
export class AssetDataRepository {
  constructor(
    @InjectModel(AssetData.name)
    private assetDataModel: Model<AssetDataDocument>,
  ) {}

  async findById(id: string): Promise<AssetDataDocument> {
    const findDoc = await this.assetDataModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Asset do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: AssetDataDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.assetDataModel.countDocuments({});

    const data = await this.assetDataModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }
}
