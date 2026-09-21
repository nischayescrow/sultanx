import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Season, SeasonDocument } from '../schemas/season.schema';
import { CreateSeasonDto, UpdateSeasonDto } from '../dto/season.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class SeasonRepository {
  constructor(
    @InjectModel(Season.name)
    private readonly seasonModel: Model<SeasonDocument>,
  ) {}

  /** Persists a new document from the DTO payload. */
  async create(data: CreateSeasonDto): Promise<SeasonDocument> {
    const doc = new this.seasonModel(data);
    return await doc.save();
  }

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

  /** Deactivate every season except the given numeric seasonId. */
  async deactivateAllExcept(seasonId: number): Promise<number> {
    const result = await this.seasonModel.updateMany(
      { isActive: true, seasonId: { $ne: seasonId } },
      { $set: { isActive: false } },
    );
    return result.modifiedCount;
  }

  /** Set Active By Season Id. */
  async setActiveBySeasonId(
    seasonId: number,
    isActive: boolean,
  ): Promise<MongoEntity<Season> | null> {
    return this.seasonModel
      .findOneAndUpdate(
        { seasonId },
        { $set: { isActive } },
        { returnDocument: 'after' },
      )
      .lean();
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

  /** Applies a partial update and returns the saved document. */
  async update(id: string, data: UpdateSeasonDto): Promise<SeasonDocument> {
    const updated = await this.seasonModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating season!',
      );
    }

    return updated;
  }

  /** Removes document(s) and related cache entries. */
  async delete(id: string): Promise<SeasonDocument> {
    const deleted = await this.seasonModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting season!',
      );
    }

    return deleted;
  }
}
