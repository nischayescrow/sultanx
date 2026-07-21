import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Car, CarDocument, CarStatus } from '../schemas/car.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class CarRepository {
  constructor(
    @InjectModel(Car.name)
    private carModel: Model<CarDocument>,
  ) {}

  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Car>> {
    const findQuery = all
      ? {
          _id: id,
        }
      : {
          _id: id,
          status: CarStatus.ACTIVE,
        };

    const query = this.carModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Car do not found!', id);
      throw new NotFoundException('Car do not found!');
    }

    return findDoc;
  }

  async findByAssetId(
    assetId: number,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Car>> {
    const findQuery = all
      ? {
          assetId,
        }
      : {
          assetId,
          status: CarStatus.ACTIVE,
        };

    const query = this.carModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Car do not found!', assetId);
      throw new NotFoundException('Car do not found!');
    }

    return findDoc;
  }

  async findAll(
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Car>[]> {
    const query = all
      ? this.carModel.find({})
      : this.carModel.find({ status: CarStatus.ACTIVE });

    if (projection) {
      query.select(projection);
    }

    const cars = await query.lean();

    return cars;
  }
}
