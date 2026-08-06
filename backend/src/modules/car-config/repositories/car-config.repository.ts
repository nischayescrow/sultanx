import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { CarConfig, CarConfigDocument } from '../schemas/car-config.schema';

@Injectable()
export class CarConfigRepository {
  constructor(
    @InjectModel(CarConfig.name)
    private readonly carConfigModel: Model<CarConfigDocument>,
  ) {}

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.carConfigModel.deleteMany({ userId });
    return result.deletedCount ?? 0;
  }
}
