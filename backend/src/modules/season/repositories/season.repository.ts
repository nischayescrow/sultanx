import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Season, SeasonDocument } from '../schemas/season.schema';
import { CreateSeasonDto, UpdateSeasonDto } from '../dto/season.dto';

@Injectable()
export class SeasonRepository {
  constructor(
    @InjectModel(Season.name)
    private readonly seasonModel: Model<SeasonDocument>,
  ) {}

  async create(data: CreateSeasonDto): Promise<SeasonDocument> {
    const doc = new this.seasonModel(data);
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Season>> {
    const query = this.seasonModel.findById(id);
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throwNotFoundException('Season not found!', id);
    }
    return findDoc;
  }

  async findBySeasonId(seasonId: number): Promise<MongoEntity<Season> | null> {
    return this.seasonModel.findOne({ seasonId }).lean();
  }

  async requireBySeasonId(seasonId: number): Promise<MongoEntity<Season>> {
    const season = await this.findBySeasonId(seasonId);
    if (!season) {
      throwNotFoundException(
        `Season with seasonId "${seasonId}" not found!`,
        seasonId,
      );
    }
    return season;
  }

  /** Active seasons, newest first. Normally there is only one. */
  async findActive(): Promise<MongoEntity<Season>[]> {
    return this.seasonModel
      .find({ isActive: true })
      .sort({ startDate: -1 })
      .lean();
  }

  async deactivateAllExcept(seasonId: number): Promise<number> {
    const result = await this.seasonModel.updateMany(
      { isActive: true, seasonId: { $ne: seasonId } },
      { $set: { isActive: false } },
    );
    return result.modifiedCount;
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Season>[]; total: number }> {
    const skip = page * limit;
    const query = this.seasonModel
      .find({})
      .sort({ seasonId: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [total, data] = await Promise.all([
      this.seasonModel.countDocuments({}),
      query.lean(),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Season>[]; total: number }> {
    const skip = page * limit;
    const searchText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const findQuery: Record<string, unknown>[] = [
      { 'name.en': { $regex: searchText, $options: 'i' } },
      { 'name.ar': { $regex: searchText, $options: 'i' } },
    ];

    const asNumber = Number(text);
    if (!Number.isNaN(asNumber)) {
      findQuery.push({ seasonId: asNumber });
    }

    if (text.toLowerCase() === 'active' || text.toLowerCase() === 'true') {
      findQuery.push({ isActive: true });
    }

    if (text.toLowerCase() === 'inactive' || text.toLowerCase() === 'false') {
      findQuery.push({ isActive: false });
    }

    const filter = { $or: findQuery };

    const query = this.seasonModel
      .find(filter)
      .sort({ seasonId: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) query.select(projection);

    const [data, total] = await Promise.all([
      query.lean(),
      this.seasonModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async update(id: string, data: UpdateSeasonDto): Promise<SeasonDocument> {
    const updated = await this.seasonModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException('Error updating season!');
    }

    return updated;
  }

  async delete(id: string): Promise<SeasonDocument> {
    const deleted = await this.seasonModel.findByIdAndDelete(id);
    if (!deleted) {
      throw new InternalServerErrorException('Error deleting season!');
    }
    return deleted;
  }
}
