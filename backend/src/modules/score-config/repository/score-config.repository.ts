import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ScoreConfig,
  ScoreConfigDocument,
  ScoreConfigStatus,
} from '../schemas/score-config.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class ScoreConfigRepository {
  constructor(
    @InjectModel(ScoreConfig.name)
    private scoreConfigModel: Model<ScoreConfigDocument>,
  ) {}

  /** Load score config by id; throws when not found. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig>> {
    const query = this.scoreConfigModel.findOne({ _id: id });
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throw new NotFoundException('Score config not found!');
    }
    return findDoc;
  }

  /** ACTIVE config row for a game mode (used by settle and cache warm). */
  async findActiveByMode(
    gameModeId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig> | null> {
    const query = this.scoreConfigModel.findOne({
      gameMode: new Types.ObjectId(gameModeId),
      status: ScoreConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  /** All ACTIVE configs for startup cache hydration. */
  async findAllActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig>[]> {
    const query = this.scoreConfigModel.find({
      status: ScoreConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  /** Paginated score config listing with total count. */
  async findAll(
    limit = 20,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<ScoreConfig>[]; total: number }> {
    const skip = page * limit;
    const total = await this.scoreConfigModel.countDocuments({});
    const query = this.scoreConfigModel
      .find({})
      .sort({ gameMode: 1, version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);
    const data = await query.lean();
    return { data, total };
  }
}
