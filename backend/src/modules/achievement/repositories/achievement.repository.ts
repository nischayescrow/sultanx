import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import { CreateAchmDocDto, UpdateAchmDocDto } from '../dto/achievementDoc.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class AchievementRepository {
  constructor(
    @InjectModel(Achievement.name)
    private achievementModel: Model<AchievementDocument>,
  ) {}

  async create(data: CreateAchmDocDto): Promise<AchievementDocument> {
    const doc = new this.achievementModel(data);
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>> {
    const query = this.achievementModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Achievement not found');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<Achievement>[];
    total: number;
  }> {
    const skip = page * limit;

    const query = this.achievementModel
      .find({})
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [totalAchms, data] = await Promise.all([
      this.achievementModel.countDocuments({}),
      query.lean(),
    ]);

    return {
      data,
      total: totalAchms,
    };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Achievement>[]; total: number }> {
    const skip = page * limit;

    const findQuery: any[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push(
        { _id: new Types.ObjectId(text) },
        { gameMode: new Types.ObjectId(text) },
      );
    } else {
      findQuery.push(
        { 'name.en': { $regex: text, $options: 'i' } },
        { 'requiredTask.en': { $regex: text, $options: 'i' } },
      );
    }

    const query = this.achievementModel
      .find({ $or: findQuery })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [data, totalAchms] = await Promise.all([
      query.lean(),
      this.achievementModel.countDocuments({ $or: findQuery }),
    ]);

    return {
      data,
      total: totalAchms,
    };
  }

  async update(
    id: string,
    data: UpdateAchmDocDto,
  ): Promise<AchievementDocument> {
    data = removeUndefined(data);

    const updated = await this.achievementModel.findByIdAndUpdate(
      id,
      { $set: data },
      {
        returnDocument: 'after',
      },
    );

    if (!updated) throw new NotFoundException('Achievement not found');

    return updated;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.achievementModel.deleteOne({ _id: id });
    if (!result.acknowledged)
      throw new NotFoundException('Achievement not found');
    return result.deletedCount === 1;
  }
}
