import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PlayerLevel,
  PlayerLevelDocument,
} from '../schemas/playerLevel.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class PlayerLevelRepository {
  constructor(
    @InjectModel(PlayerLevel.name)
    private plLevelModel: Model<PlayerLevelDocument>,
  ) {}
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    const query = this.plLevelModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Level do not found!');
    }

    return findDoc;
  }

  async findByLevelNo(
    level: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    const query = this.plLevelModel.findOne({
      level,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Level do not found!');
    }

    return findDoc;
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>[]> {
    const query = this.plLevelModel.find({}).sort({ level: 1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }
}
