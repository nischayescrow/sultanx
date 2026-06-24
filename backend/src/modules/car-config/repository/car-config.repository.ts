import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
} from '../dto/create-car-config.dto';
import { CarConfig, CarConfigDocument } from '../schema/car-config.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class CarConfigRepository {
  constructor(
    @InjectModel(CarConfig.name)
    private carInvetoryModel: Model<CarConfigDocument>,
  ) {}

  async create(data: CreateCarConfigDto): Promise<CarConfigDocument> {
    const carInvetory = new this.carInvetoryModel(data);
    return await carInvetory.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>> {
    const query = this.carInvetoryModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findConfig = await query.lean();

    if (!findConfig) {
      throw new NotFoundException('Car config do not found!');
    }

    return findConfig;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>[]> {
    const query = this.carInvetoryModel.find({
      userId,
    });

    if (projection) {
      query.select(projection);
    }

    const findConfigs = await query.lean();

    return findConfigs;
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>[]> {
    const query = this.carInvetoryModel.find({});

    if (projection) {
      query.select(projection);
    }

    const findConfigs = await query.lean();

    return findConfigs;
  }

  async update(
    id: string,
    data: Partial<UpdateCarConfigDto>,
  ): Promise<CarConfigDocument | null> {
    const findInvetory = await this.findById(id);

    if (!findInvetory) {
      return null;
    }

    const updatedMatchHistory = await this.carInvetoryModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    // console.log('updatedMatchHistory: ', updatedMatchHistory);

    return updatedMatchHistory;
  }

  async delete(id: string): Promise<CarConfigDocument | null> {
    return await this.carInvetoryModel.findByIdAndDelete(id);
  }
}
