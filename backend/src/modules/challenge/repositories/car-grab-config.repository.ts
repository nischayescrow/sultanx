import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CarGrabConfig,
  CarGrabConfigDocument,
  CarGrabConfigStatus,
} from '../schemas/car-grab-config.schema';

@Injectable()
export class CarGrabConfigRepository {
  constructor(
    @InjectModel(CarGrabConfig.name)
    private readonly carGrabConfigModel: Model<CarGrabConfigDocument>,
  ) {}

  /** Latest active published config for a game mode. Older versions stay in the collection. */
  async findLatestActive(
    gameModeId: string,
  ): Promise<MongoEntity<CarGrabConfig> | null> {
    if (!gameModeId || !Types.ObjectId.isValid(gameModeId)) {
      return null;
    }
    return this.carGrabConfigModel
      .findOne({
        gameMode: new Types.ObjectId(gameModeId),
        status: CarGrabConfigStatus.ACTIVE,
      })
      .sort({ configVersion: -1 })
      .lean();
  }
}
