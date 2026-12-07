import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Season, SeasonDocument } from '../schemas/season.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class SeasonRepository {
  constructor(
    @InjectModel(Season.name)
    private readonly seasonModel: Model<SeasonDocument>,
  ) {}

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Season>> {
    const query = this.seasonModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Season not found!');
    }

    return findDoc;
  }

  /** Queries records by By Season Id. */
  async findBySeasonId(
    seasonId: number,
  ): Promise<MongoEntity<Season> | null> {
    return this.seasonModel.findOne({ seasonId }).lean();
  }

  /** Require By Season Id for API or internal callers. */
  async requireBySeasonId(seasonId: number): Promise<MongoEntity<Season>> {
    const season = await this.findBySeasonId(seasonId);
    if (!season) {
      throw new NotFoundException(`Season with seasonId "${seasonId}" not found!`);
    }
    return season;
  }

  /** Find Active. */
  async findActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<Season>[]> {
    const query = this.seasonModel
      .find({ isActive: true })
      .sort({ startDate: -1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Season>[]; total: number }> {
    const skip = page * limit;
    const total = await this.seasonModel.countDocuments({});

    const query = this.seasonModel
      .find({})
      .sort({ seasonId: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    return { data, total };
  }
}
