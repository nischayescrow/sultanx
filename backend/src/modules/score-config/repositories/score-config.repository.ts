import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { throwNotFoundException } from '@/utils/notFoundException';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from '../dto/score-config.dto';
import {
  ScoreBoardLabelCopy,
  ScoreConfig,
  ScoreConfigDocument,
  ScoreConfigStatus,
} from '../schemas/score-config.schema';

@Injectable()
export class ScoreConfigRepository {
  constructor(
    @InjectModel(ScoreConfig.name)
    private scoreConfigModel: Model<ScoreConfigDocument>,
  ) {}

  async create(
    data: Omit<CreateScoreConfigDto, 'labels'> & {
      labels?: ScoreBoardLabelCopy;
    },
  ): Promise<ScoreConfigDocument> {
    const doc = new this.scoreConfigModel({
      ...data,
      gameMode: new Types.ObjectId(data.gameMode),
      challenges: (data.challenges ?? []).map(
        (id) => new Types.ObjectId(id),
      ),
    });
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig>> {
    const query = this.scoreConfigModel.findById(id);
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throwNotFoundException('Score config not found!', id);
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

  async existsByChallengeId(challengeId: string): Promise<boolean> {
    const count = await this.scoreConfigModel.countDocuments({
      challenges: new Types.ObjectId(challengeId),
    });
    return count > 0;
  }

  async findByChallengeId(
    challengeId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ScoreConfig>[]> {
    const query = this.scoreConfigModel.find({
      challenges: new Types.ObjectId(challengeId),
    });
    if (projection) query.select(projection);
    return query.lean();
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

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<ScoreConfig>[]; total: number }> {
    const skip = page * limit;
    const query = this.scoreConfigModel
      .find({})
      .sort({ gameMode: 1, version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [total, data] = await Promise.all([
      this.scoreConfigModel.countDocuments({}),
      query.lean(),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<ScoreConfig>[]; total: number }> {
    const skip = page * limit;
    const findQuery: Record<string, unknown>[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push(
        { _id: new Types.ObjectId(text) },
        { gameMode: new Types.ObjectId(text) },
      );
    }

    const statusMatch = Object.values(ScoreConfigStatus).find(
      (status) => status.toLowerCase() === text.toLowerCase(),
    );
    if (statusMatch) {
      findQuery.push({ status: statusMatch });
    }

    const version = Number(text);
    if (!Number.isNaN(version) && text.trim() !== '') {
      findQuery.push({ version });
    }

    if (findQuery.length === 0) {
      return { data: [], total: 0 };
    }

    const filter = { $or: findQuery };
    const query = this.scoreConfigModel
      .find(filter)
      .sort({ gameMode: 1, version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [data, total] = await Promise.all([
      query.lean(),
      this.scoreConfigModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: UpdateScoreConfigDto,
  ): Promise<ScoreConfigDocument> {
    const { gameMode, challenges, ...rest } = removeUndefined(data);
    const updatePayload: Record<string, unknown> = { ...rest };
    if (gameMode) {
      updatePayload.gameMode = new Types.ObjectId(gameMode);
    }
    if (challenges !== undefined) {
      updatePayload.challenges = challenges.map(
        (challengeId) => new Types.ObjectId(challengeId),
      );
    }

    const updated = await this.scoreConfigModel.findByIdAndUpdate(
      id,
      { $set: updatePayload },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throwNotFoundException('Score config not found!', id);
    }
    return updated;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.scoreConfigModel.deleteOne({ _id: id });
    if (!result.acknowledged || result.deletedCount !== 1) {
      throwNotFoundException('Score config not found!', id);
    }
    return true;
  }

  async existsByGameMode(gameModeId: string): Promise<boolean> {
    return !!(await this.scoreConfigModel.exists({
      gameMode: new Types.ObjectId(gameModeId),
    }));
  }
}
