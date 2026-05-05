import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  LevelProgress,
  LevelProgressDocument,
} from '../schemas/level-progress.schema';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from '../dto/level-progress.dto';

@Injectable()
export class LevelProgressRepository {
  constructor(
    @InjectModel(LevelProgress.name)
    private levelProgressModel: Model<LevelProgressDocument>,
  ) {}

  async create(data: CreateLevelProgressDto): Promise<LevelProgressDocument> {
    const levelDoc = new this.levelProgressModel(data);
    return await levelDoc.save();
  }

  async findByUserId(user_id: string): Promise<LevelProgressDocument[]> {
    const findDoc = await this.levelProgressModel.find({ user_id });

    if (!findDoc) {
      throw new BadRequestException('Level progress document do not found!');
    }

    return findDoc;
  }

  async findById(id: string): Promise<LevelProgressDocument> {
    const findDoc = await this.levelProgressModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Level progress document do not found!');
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateLevelProgressDto,
  ): Promise<LevelProgressDocument> {
    const updated = await this.levelProgressModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Level progress!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<LevelProgressDocument> {
    const deleted = await this.levelProgressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Level progress!',
      );
    }

    return deleted;
  }
}
