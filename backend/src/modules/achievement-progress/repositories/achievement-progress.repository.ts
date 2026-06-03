import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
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

  async findByUserId(user_id: string): Promise<AchmtProgressDoc[]> {
    // console.log('findByUserId', user_id);
    const findDocs = await this.achievementProgressModel.find({ user_id });

    if (findDocs.length < 1) {
      throw new BadRequestException(
        'Achievement progress document do not found! - findByUserId',
      );
    }

    return findDocs;
  }

  async findById(id: string): Promise<AchmtProgressDoc> {
    // console.log('findById', id);
    const findDoc = await this.achievementProgressModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException(
        'Achievement progress document do not found!- findById',
      );
    }

    return findDoc;
  }

  async findByAchmId(id: string): Promise<AchmtProgressDoc> {
    // console.log('findByAchmId', id);
    const findDoc = await this.achievementProgressModel.findOne({
      achievement_id: id,
    });

    if (!findDoc) {
      throw new BadRequestException(
        'Achievement progress document do not found! - findByUserId',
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
}
