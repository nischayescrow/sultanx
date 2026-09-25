import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Car, CarDocument, CarStatus } from '../schemas/car.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class CarRepository {
  private readonly logger = new Logger(CarRepository.name);

  constructor(
    @InjectModel(Car.name)
    private carModel: Model<CarDocument>,
  ) {}

  /** Finds a car by Mongo id, optionally including inactive rows. */
  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Car>> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Car id is invalid: "${id}"`);
      throw new NotFoundException('Car not found!');
    }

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
      this.logger.warn(`Car not found for id=${id}`);
      throw new NotFoundException('Car not found!');
    }

    return findDoc;
  }

  /** Finds a car by catalog `assetId`. */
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
      this.logger.warn(`Car not found for assetId=${assetId}`);
      throw new NotFoundException('Car not found!');
    }

    return findDoc;
  }

  /** Returns all cars, filtered to active status unless `all` is true. */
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

    return await query.lean();
  }
}
