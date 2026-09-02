import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Season, SeasonDocument } from '../schemas/season.schema';
import { CreateSeasonDto, UpdateSeasonDto } from '../dto/season.dto';
import { MongoEntity } from '@/types/common.type';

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

  async findById(id: string): Promise<MongoEntity<Season>> {
    const doc = await this.seasonModel.findById(id).lean();
    if (!doc) {
      throw new NotFoundException('Season not found!');
    }
    return doc;
  }

  async findBySeasonId(seasonId: number): Promise<MongoEntity<Season> | null> {
    return this.seasonModel.findOne({ seasonId }).lean();
  }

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
  ): Promise<{ data: MongoEntity<Season>[]; total: number }> {
    const skip = page * limit;
    const [data, total] = await Promise.all([
      this.seasonModel
        .find({})
        .sort({ seasonId: -1 })
        .limit(limit)
        .skip(skip)
        .lean(),
      this.seasonModel.countDocuments({}),
    ]);
    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<Season>[]; total: number }> {
    const skip = page * limit;
    const searchText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter = {
      $or: [
        { 'name.en': { $regex: searchText, $options: 'i' } },
        { 'name.ar': { $regex: searchText, $options: 'i' } },
      ],
    };

    const [data, total] = await Promise.all([
      this.seasonModel
        .find(filter)
        .sort({ seasonId: -1 })
        .limit(limit)
        .skip(skip)
        .lean(),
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
