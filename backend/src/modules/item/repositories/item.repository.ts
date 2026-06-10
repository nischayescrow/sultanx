import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Item, ItemDocument } from '../schemas/item.schema';
import { ItemPayload } from '../types/item.type';

@Injectable()
export class ItemRepository {
  constructor(
    @InjectModel(Item.name)
    private itemModel: Model<ItemDocument>,
  ) {}

  async create(data: ItemPayload): Promise<ItemDocument> {
    const doc = new this.itemModel(data);
    return await doc.save();
  }

  async findByName(name: string): Promise<ItemDocument | null> {
    const findDoc = await this.itemModel.findOne({
      name: {
        en: name,
      },
    });

    return findDoc ?? null;
  }

  async findById(id: string): Promise<ItemDocument> {
    const findDoc = await this.itemModel.findOne({ _id: id });

    if (!findDoc) {
      throw new NotFoundException('Item do not found!');
    }

    return findDoc;
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: ItemDocument[]; total: number }> {
    const skip = page * limit;

    let findQuery: Record<string, any> = {};

    if (Types.ObjectId.isValid(text)) {
      findQuery = { _id: new Types.ObjectId(text) };
    } else {
      findQuery = {
        $or: [
          { name: { $regex: text, $options: 'i' } },
          { description: { $regex: text, $options: 'i' } },
        ],
      };
    }

    const items = await this.itemModel.find(findQuery).limit(limit).skip(skip);

    const totalItems = await this.itemModel.countDocuments(findQuery);

    return {
      data: items,
      total: totalItems,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: ItemDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const items = await this.itemModel.find({}).limit(limit).skip(skip);
    const totalItems = await this.itemModel.countDocuments({});

    return {
      data: items,
      total: totalItems,
    };
  }

  async update(id: string, data: Partial<ItemPayload>): Promise<ItemDocument> {
    const updated = await this.itemModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Item!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<ItemDocument> {
    const deleted = await this.itemModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Item!',
      );
    }

    return deleted;
  }
}
