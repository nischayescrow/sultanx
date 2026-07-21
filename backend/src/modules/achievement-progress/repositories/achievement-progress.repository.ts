import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  AchievementProgress,
  AchmtProgressDoc,
} from '../schemas/achievement-progress.schema';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from '../dto/achievement-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class AchmtProgressRepository {
  constructor(
    @InjectModel(AchievementProgress.name)
    private achievementProgressModel: Model<AchmtProgressDoc>,
  ) {}

  async create(data: CreateAchmtProgressDto): Promise<AchmtProgressDoc> {
    const doc = new this.achievementProgressModel(data);
    return await doc.save();
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>[]> {
    const query = this.achievementProgressModel.find({ userId });

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>> {
    const query = this.achievementProgressModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Achievement progress document do not found!', id);
      throw new NotFoundException(
        'Achievement progress document do not found!',
      );
    }

    return findDoc;
  }

  async findByAchmId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AchievementProgress>> {
    const query = this.achievementProgressModel.findOne({
      achievementId: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Achievement progress document do not found!', id);
      throw new NotFoundException(
        'Achievement progress document do not found!',
      );
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateAchmtProgressDto,
  ): Promise<AchmtProgressDoc> {
    const updated = await this.achievementProgressModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Achievement progress!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<AchmtProgressDoc> {
    const deleted = await this.achievementProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Achievement progress!',
      );
    }

    return deleted;
  }

  async deleteByUserId(userId: string) {
    await this.achievementProgressModel.deleteMany({ userId });
  }
}
