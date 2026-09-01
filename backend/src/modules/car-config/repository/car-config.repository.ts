import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DeleteResult, Model } from 'mongoose';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
  UpdateUserCarConfigDto,
} from '../dto/create-car-config.dto';
import { CarConfig, CarConfigDocument } from '../schema/car-config.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { toDotNotation } from '@/utils/helperFunctions';

@Injectable()
export class CarConfigRepository {
  constructor(
    @InjectModel(CarConfig.name)
    private carConfigModel: Model<CarConfigDocument>,
  ) {}

  async create(data: CreateCarConfigDto): Promise<CarConfigDocument> {
    const carInvetory = new this.carConfigModel(data);
    return await carInvetory.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>> {
    const query = this.carConfigModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findConfig = await query.lean();

    if (!findConfig) {
      console.log('Car config do not found!', id);
      throw new NotFoundException('Car config do not found!');
    }

    return findConfig;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>[]> {
    const query = this.carConfigModel
      .find({
        userId,
      })
      .sort({ createdAt: 1 });

    if (projection) {
      query.select(projection);
    }

    const findConfigs = await query.lean();

    return findConfigs;
  }

  async updateById(
    id: string,
    data: Partial<UpdateCarConfigDto | UpdateUserCarConfigDto>,
  ): Promise<CarConfigDocument> {
    data = toDotNotation(data);

    const updated = await this.carConfigModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      console.log('Error occured while updating car config!', id);
      throw new NotFoundException('Error occured while updating car config!');
    }

    return updated;
  }

  async deleteById(id: string): Promise<CarConfigDocument> {
    const deleted = await this.carConfigModel.findByIdAndDelete(id, {
      returnDocument: 'after',
    });

    if (!deleted) {
      console.log('Error occured while deleting car config!', id);
      throw new NotFoundException('Error occured while deleting car config!');
    }

    return deleted;
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.carConfigModel.deleteMany({ userId });
  }

  /** Clears eqpPlateNumber wherever it matches (returns modified count). */
  async clearPlateEquip(userId: string, plateAssetId: number): Promise<number> {
    const result = await this.carConfigModel.updateMany(
      { userId, eqpPlateNumber: plateAssetId },
      { $set: { eqpPlateNumber: 0 } },
    );
    return result.modifiedCount;
  }

  /** Unequips plate from every config except the target config. */
  async clearPlateFromOtherConfigs(
    userId: string,
    plateAssetId: number,
    keepConfigId: string,
  ): Promise<number> {
    const result = await this.carConfigModel.updateMany(
      {
        userId,
        _id: { $ne: keepConfigId },
        eqpPlateNumber: plateAssetId,
      },
      { $set: { eqpPlateNumber: 0 } },
    );
    return result.modifiedCount;
  }
}
