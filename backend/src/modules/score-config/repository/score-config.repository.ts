import { Injectable, Logger, NotFoundException } from '@nestjs/common';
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
  private readonly logger = new Logger(ScoreConfigRepository.name);

  constructor(
    @InjectModel(ScoreConfig.name)
    private scoreConfigModel: Model<ScoreConfigDocument>,
  ) {}

  /** ACTIVE config row for a game mode (used by settle and cache warm). */
  async findActiveByMode(
    gameModeId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig> | null> {
    if (!gameModeId || !Types.ObjectId.isValid(gameModeId)) {
      this.logger.warn(
        `Score config gameModeId is invalid: "${gameModeId}"`,
      );
      throw new NotFoundException(
        `Active score config not found for gameMode ${gameModeId}`,
      );
    }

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
}
