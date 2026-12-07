import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Mission, MissionDocument } from '../schemas/mission.schema';
import { CreateMissionDto, UpdateMissionDto } from '../dto/mission.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class MissionRepository {
  constructor(
    @InjectModel(Mission.name)
    private readonly missionModel: Model<MissionDocument>,
  ) {}

  /** Persists a new document from the DTO payload. */
  async create(data: CreateMissionDto): Promise<MissionDocument> {
    const doc = new this.missionModel(data);
    return await doc.save();
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Mission>> {
    const query = this.missionModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Mission not found!');
    }

    return findDoc;
  }

  /** Queries records by By Season And Mission Id. */
  async findBySeasonAndMissionId(
    seasonId: number,
    missionId: number,
  ): Promise<MongoEntity<Mission> | null> {
    return this.missionModel.findOne({ seasonId, missionId }).lean();
  }

  /** Queries records by By Season Id. */
  async findBySeasonId(
    seasonId: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Mission>[]> {
    const query = this.missionModel
      .find({ seasonId, isActive: true })
      .sort({ type: 1, week: 1, day: 1, missionId: 1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Find Active. */
  async findActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<Mission>[]> {
    const query = this.missionModel
      .find({ isActive: true })
      .sort({ seasonId: -1, missionId: 1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Mission>[]; total: number }> {
    const skip = page * limit;
    const total = await this.missionModel.countDocuments({});

    const query = this.missionModel
      .find({})
      .sort({ seasonId: -1, missionId: 1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    return { data, total };
  }

  /** Applies a partial update and returns the saved document. */
  async update(id: string, data: UpdateMissionDto): Promise<MissionDocument> {
    const updated = await this.missionModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating mission!',
      );
    }

    return updated;
  }

  /** Removes document(s) and related cache entries. */
  async delete(id: string): Promise<MissionDocument> {
    const deleted = await this.missionModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting mission!',
      );
    }

    return deleted;
  }
}
