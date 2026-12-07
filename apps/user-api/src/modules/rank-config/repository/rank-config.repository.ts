import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  RankConfig,
  RankConfigDocument,
  RankConfigStatus,
} from '../schemas/rank-config.schema';

@Injectable()
export class RankConfigRepository {
  constructor(
    @InjectModel(RankConfig.name)
    private readonly configModel: Model<RankConfigDocument>,
  ) {}

  /** The single admin-managed active rules document. */
  async findActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig> | null> {
    const query = this.configModel.findOne({
      status: RankConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }
}
