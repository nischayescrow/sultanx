import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { StoreItem, StoreItemDocument } from '../schemas/store-item.schema';

@Injectable()
export class StoreItemRepository {
  constructor(
    @InjectModel(StoreItem.name)
    private storeItemModel: Model<StoreItemDocument>,
  ) {}
  async findById(id: string): Promise<StoreItemDocument> {
    const findDoc = await this.storeItemModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Store Item do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: StoreItemDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.storeItemModel.countDocuments({});

    const data = await this.storeItemModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }
}
