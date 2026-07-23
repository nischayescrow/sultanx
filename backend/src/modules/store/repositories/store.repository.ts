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

@Injectable()
export class StoreRepository {
  constructor(
    @InjectModel(Store.name)
    private storeModel: Model<StoreDocument>,
  ) {}

  async create(data: CreateStoreDto): Promise<StoreDocument> {
    const doc = new this.storeModel(data);
    return await doc.save();
  }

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

  async findActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<Store>[]> {
    const query = this.storeModel
      .find({ isActive: true })
      .sort({ sortOrder: 1, createdAt: 1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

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
