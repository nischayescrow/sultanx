import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  MissionProgress,
  MissionProgressDocument,
} from '../schemas/mission-progress.schema';
import {
  CreateMissionProgressDto,
  UpdateMissionProgressDto,
} from '../dto/mission-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class MissionProgressRepository {
  constructor(
    @InjectModel(MissionProgress.name)
    private readonly progressModel: Model<MissionProgressDocument>,
  ) {}

  async create(
    data: CreateMissionProgressDto,
  ): Promise<MissionProgressDocument> {
    const doc = new this.progressModel({
      ...data,
      userId: new Types.ObjectId(data.userId),
      missionId: new Types.ObjectId(data.missionId),
    });
    return await doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MissionProgress>> {
    const query = this.progressModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Mission progress not found!');
    }

    return findDoc;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MissionProgress>[]> {
    const query = this.progressModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: 1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  async findOneByUserAndMission(
    userId: string,
    missionId: string,
  ): Promise<MongoEntity<MissionProgress> | null> {
    return this.progressModel
      .findOne({
        userId: new Types.ObjectId(userId),
        missionId: new Types.ObjectId(missionId),
      })
      .lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<MissionProgress>[]; total: number }> {
    const skip = page * limit;
    const total = await this.progressModel.countDocuments({});

    const query = this.progressModel
      .find({})
      .sort({ createdAt: 1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    return { data, total };
  }

  async update(
    id: string,
    data: UpdateMissionProgressDto,
  ): Promise<MissionProgressDocument> {
    const payload: Record<string, unknown> = { ...data };

    if (data.userId) {
      payload.userId = new Types.ObjectId(data.userId);
    }
    if (data.missionId) {
      payload.missionId = new Types.ObjectId(data.missionId);
    }

    const updated = await this.progressModel.findByIdAndUpdate(id, payload, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating mission progress!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<MissionProgressDocument> {
    const deleted = await this.progressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting mission progress!',
      );
    }

    return deleted;
  }
}
