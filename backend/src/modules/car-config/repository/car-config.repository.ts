import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
} from '../dto/create-car-config.dto';
import { CarConfig, CarConfigDocument } from '../schema/car-config.schema';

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

  async findById(id: string): Promise<CarConfigDocument | null> {
    const findInvetory = await this.carInvetoryModel.findOne({ _id: id });

    return findInvetory;
  }

  async findByUserId(userId: string): Promise<CarConfigDocument[]> {
    const findInvetory = await this.carInvetoryModel.find({
      userId,
    });

    return findInvetory;
  }

  async findAll(): Promise<CarConfigDocument[]> {
    return await this.carInvetoryModel.find({});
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
