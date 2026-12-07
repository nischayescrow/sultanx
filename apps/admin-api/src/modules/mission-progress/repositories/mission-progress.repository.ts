import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  MissionProgress,
  MissionProgressDocument,
} from '../schemas/mission-progress.schema';

@Injectable()
export class MissionProgressRepository {
  constructor(
    @InjectModel(MissionProgress.name)
    private readonly model: Model<MissionProgressDocument>,
  ) {}

  findByUserId(userId: string): Promise<MongoEntity<MissionProgress>[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ seasonId: -1 })
      .lean<MongoEntity<MissionProgress>[]>();
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
