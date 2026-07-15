import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import { removeUndefined } from '../../../utils/helperFunctions';
import { Car, CarDocument, CarStatus } from '../schemas/car.schema';
import { CarPayload } from '../types/car.type';

interface CarListResult {
  data: MongoEntity<Car>[];
  total: number;
}

@Injectable()
export class CarRepository {
  constructor(
    @InjectModel(Car.name)
    private readonly carModel: Model<CarDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Car>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid car id!');
    }

    const query = this.carModel.findById(id);
    if (projection) query.select(projection);

    const car = await query.lean();
    if (!car) throw new NotFoundException('Car not found!');

    return car;
  }

  async findByAssetId(assetId: number): Promise<MongoEntity<Car> | null> {
    return this.carModel.findOne({ assetId }).lean();
  }

  async findAll(limit = 10, page = 0, all = false): Promise<CarListResult> {
    const filter = all ? {} : { status: { $ne: CarStatus.DELETED } };
    const query = this.carModel.find(filter);
    if (!all) query.limit(limit).skip(page * limit);

    const [data, total] = await Promise.all([
      query.sort({ createdAt: -1 }).lean(),
      this.carModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async search(text: string, limit = 10, page = 0): Promise<CarListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const or: Record<string, unknown>[] = [
      { 'name.en': { $regex: escapedText, $options: 'i' } },
    ];

    if (isValidObjectId(text)) or.push({ _id: new Types.ObjectId(text) });
    const numericText = Number(text);
    if (Number.isInteger(numericText)) or.push({ assetId: numericText });

    const query = this.carModel
      .find({ $or: or })
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(page * limit);

    const [data, total] = await Promise.all([
      query.lean(),
      this.carModel.countDocuments({ $or: or }),
    ]);

    return { data, total };
  }

  async create(data: CarPayload): Promise<CarDocument> {
    try {
      return await new this.carModel(data).save();
    } catch (error: any) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async update(
    id: string,
    data: Partial<CarPayload>,
  ): Promise<MongoEntity<Car>> {
    try {
      const car = await this.carModel
        .findByIdAndUpdate(
          id,
          { $set: removeUndefined(data) },
          { returnDocument: 'after' },
        )
        .lean();

      if (!car) throw new NotFoundException('Car not found!');
      return car;
    } catch (error: any) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<MongoEntity<Car>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid car id!');
    }

    const car = await this.carModel
      .findByIdAndUpdate(
        id,
        { $set: { status: CarStatus.DELETED } },
        { returnDocument: 'after' },
      )
      .lean();

    if (!car) throw new NotFoundException('Car not found!');
    return car;
  }

  private handleDuplicate(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new BadRequestException('A car with this asset id already exists!');
    }
  }
}
