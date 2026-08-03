import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  ScoreConfig,
  ScoreConfigDocument,
  ScoreConfigStatus,
} from '../schemas/score-config.schema';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from '../dto/score-config.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class ScoreConfigRepository {
  constructor(
    @InjectModel(ScoreConfig.name)
    private scoreConfigModel: Model<ScoreConfigDocument>,
  ) {}

  async create(data: CreateScoreConfigDto): Promise<ScoreConfigDocument> {
    const doc = new this.scoreConfigModel({
      ...data,
      gameMode: new Types.ObjectId(data.gameMode),
    });
    return await doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig>> {
    const query = this.scoreConfigModel.findOne({ _id: id });
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throw new NotFoundException('Score config not found!');
    }
    return findDoc;
  }

  async findActiveByMode(
    gameModeId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig> | null> {
    const query = this.scoreConfigModel.findOne({
      gameMode: new Types.ObjectId(gameModeId),
      status: ScoreConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  async deactivateOthersByMode(
    gameModeId: string,
    exceptId?: string,
  ): Promise<void> {
    const filter: Record<string, unknown> = {
      gameMode: new Types.ObjectId(gameModeId),
      status: ScoreConfigStatus.ACTIVE,
    };
    if (exceptId) {
      filter._id = { $ne: new Types.ObjectId(exceptId) };
    }
    await this.scoreConfigModel.updateMany(filter, {
      $set: { status: ScoreConfigStatus.INACTIVE },
    });
  }

  async findAllActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig>[]> {
    const query = this.scoreConfigModel.find({
      status: ScoreConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  async findAll(
    limit = 20,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<ScoreConfig>[]; total: number }> {
    const skip = page * limit;
    const total = await this.scoreConfigModel.countDocuments({});
    const query = this.scoreConfigModel
      .find({})
      .sort({ gameMode: 1, version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);
    const data = await query.lean();
    return { data, total };
  }

  async update(
    id: string,
    data: UpdateScoreConfigDto,
  ): Promise<ScoreConfigDocument> {
    const { gameMode, ...rest } = data;
    const updatePayload: Record<string, unknown> = { ...rest };
    if (gameMode) {
      updatePayload.gameMode = new Types.ObjectId(gameMode);
    }

    const updated = await this.scoreConfigModel.findByIdAndUpdate(
      id,
      updatePayload,
      {
        returnDocument: 'after',
      },
    );
    if (!updated) {
      throw new InternalServerErrorException(
        'Error occurred while updating score config!',
      );
    }
    return updated;
  }

  async delete(id: string): Promise<ScoreConfigDocument> {
    const deleted = await this.scoreConfigModel.findByIdAndDelete(id);
    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occurred while deleting score config!',
      );
    }
    return deleted;
  }
}
