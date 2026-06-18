import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Achievement,
  AchievementDocument,
} from '../schemas/achievement.schema';
import { CreateAchmDocDto, UpdateAchmDocDto } from '../dto/achievementDoc.dto';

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

  async findById(id: string): Promise<AchievementDocument> {
    const findDoc = await this.achievementModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Achievement do not found!');
    }

    return findDoc;
  }

  async findByGameMode(id: string): Promise<AchievementDocument[]> {
    const findDos = await this.achievementModel.find({ game_mode: id });

    return findDos;
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: AchievementDocument[]; total: number }> {
    const skip = page * limit;

    const findQuery: any[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push(
        { _id: new Types.ObjectId(text) },
        { game_mode: new Types.ObjectId(text) },
      );
    } else {
      findQuery.push(
        { 'name.en': { $regex: text, $options: 'i' } },
        { 'requiredTask.en': { $regex: text, $options: 'i' } },
      );
    }

    const playerAchms = await this.achievementModel
      .find({ $or: findQuery })
      .limit(limit)
      .skip(skip);

    const totalAchms = await this.achievementModel.countDocuments({
      $or: findQuery,
    });

    return {
      data: playerAchms,
      total: totalAchms,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: AchievementDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const playerAchms = await this.achievementModel
      .find({})
      .limit(limit)
      .skip(skip);
    const totalAchms = await this.achievementModel.countDocuments({});

    return {
      data: playerAchms,
      total: totalAchms,
    };
  }

  async update(
    id: string,
    data: UpdateAchmDocDto,
  ): Promise<AchievementDocument> {
    const updated = await this.achievementModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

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
