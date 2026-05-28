import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Item, ItemDocument } from '../schemas/item.schema';

@Injectable()
export class ItemRepository {
  constructor(
    @InjectModel(Item.name)
    private itemModel: Model<ItemDocument>,
  ) {}

  async findById(id: string): Promise<ItemDocument> {
    const findDoc = await this.itemModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Reward Item do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: ItemDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.itemModel.countDocuments({});

    const data = await this.itemModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }
}
