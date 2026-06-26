import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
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
      throw new NotFoundException('Car do not found!');
    }

    return findDoc;
  }

  async findByName(
    name: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Car>> {
    const findQuery = all
      ? {
          'name.en': name,
        }
      : {
          'name.en': name,
          status: CarStatus.ACTIVE,
        };

    const query = this.carModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Car do not found!');
    }

    return findDoc;
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 1,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Car>[]; total: number }> {
    const skip = (page - 1) * limit;
    const findQuery = {
      $or: [{ 'name.en': { $regex: text, $options: 'i' } }],
    };

    const totalCars = await this.carModel.countDocuments(findQuery);

    const query = this.carModel.find(findQuery).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const cars = await query.lean();

    return {
      data: cars,
      total: totalCars,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 1,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<Car>[];
    total: number;
  }> {
    const skip = (page - 1) * limit;

    const totalCars = await this.carModel.countDocuments({});

    const query = this.carModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const cars = await query.lean();

    return {
      data: cars,
      total: totalCars,
    };
  }
}
