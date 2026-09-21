import { Injectable, NotFoundException } from '@nestjs/common';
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

  /** Persists a new document from the DTO payload. */
  async create(data: Partial<RankConfig>): Promise<RankConfigDocument> {
    const doc = new this.configModel(data);
    return doc.save();
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig>> {
    const query = this.configModel.findOne({ _id: id });
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throw new NotFoundException('Rank config not found!');
    }
    return findDoc;
  }

  /** Find Active. */
  async findActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig> | null> {
    const query = this.configModel.findOne({
      status: RankConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  /** Paginated or full list with optional Redis cache. */
  async findAllActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig>[]> {
    const query = this.configModel.find({
      status: RankConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 20,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<RankConfig>[]; total: number }> {
    const skip = page * limit;
    const total = await this.configModel.countDocuments({});
    const query = this.configModel
      .find({})
      .sort({ version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);
    const data = await query.lean();
    return { data, total };
  }
}
