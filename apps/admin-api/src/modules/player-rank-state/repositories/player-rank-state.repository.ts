import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  PlayerRankState,
  PlayerRankStateDocument,
} from '../schemas/player-rank-state.schema';

@Injectable()
export class PlayerRankStateRepository {
  constructor(
    @InjectModel(PlayerRankState.name)
    private readonly model: Model<PlayerRankStateDocument>,
  ) {}

  findByUserId(userId: string): Promise<MongoEntity<PlayerRankState>[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ seasonId: -1 })
      .lean<MongoEntity<PlayerRankState>[]>();
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
