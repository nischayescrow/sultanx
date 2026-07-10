import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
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
    return await doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Achievement>> {
    const query = this.achievementModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Achievement !');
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

    const totalAchms = await this.achievementModel.countDocuments({});

    const query = this.achievementModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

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
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    const totalAchms = await this.achievementModel.countDocuments({
      $or: findQuery,
    });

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

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Achievement!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<AchievementDocument> {
    const deleted = await this.achievementModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Achievement!',
      );
    }

    return deleted;
  }
}
