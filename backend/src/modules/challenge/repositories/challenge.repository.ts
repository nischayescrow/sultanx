import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { throwNotFoundException } from '@/utils/notFoundException';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  CreateChallengeDocDto,
  UpdateChallengeDocDto,
} from '../dto/challengeDoc.dto';
import {
  Challenge,
  ChallengeDocument,
  ChallengeStatus,
} from '../schemas/challenge.schema';

@Injectable()
export class ChallengeRepository {
  constructor(
    @InjectModel(Challenge.name)
    private challengeModel: Model<ChallengeDocument>,
  ) {}

  async create(data: CreateChallengeDocDto): Promise<ChallengeDocument> {
    const doc = new this.challengeModel({
      ...data,
      gameMode: new Types.ObjectId(String(data.gameMode)),
    });
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge>> {
    const query = this.challengeModel.findById(id);
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throwNotFoundException('Challenge not found!', id);
    }
    return findDoc;
  }

  async findByCode(
    code: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge> | null> {
    const query = this.challengeModel.findOne({ code: code.trim() });
    if (projection) query.select(projection);
    return query.lean();
  }

  async findAllActiveByMode(
    gameModeId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge>[]> {
    const query = this.challengeModel
      .find({
        gameMode: new Types.ObjectId(gameModeId),
        status: ChallengeStatus.ACTIVE,
      })
      .sort({ code: 1 });
    if (projection) query.select(projection);
    return query.lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Challenge>[]; total: number }> {
    const skip = page * limit;
    const query = this.challengeModel
      .find({})
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [total, data] = await Promise.all([
      this.challengeModel.countDocuments({}),
      query.lean(),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Challenge>[]; total: number }> {
    const skip = page * limit;
    const findQuery: Record<string, unknown>[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push(
        { _id: new Types.ObjectId(text) },
        { gameMode: new Types.ObjectId(text) },
      );
    }

    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    findQuery.push(
      { code: { $regex: escapedText, $options: 'i' } },
      { 'name.en': { $regex: escapedText, $options: 'i' } },
      { metric: { $regex: escapedText, $options: 'i' } },
    );

    const statusMatch = Object.values(ChallengeStatus).find(
      (status) => status.toLowerCase() === text.toLowerCase(),
    );
    if (statusMatch) {
      findQuery.push({ status: statusMatch });
    }

    const filter = { $or: findQuery };
    const query = this.challengeModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [data, total] = await Promise.all([
      query.lean(),
      this.challengeModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: UpdateChallengeDocDto,
  ): Promise<ChallengeDocument> {
    const { gameMode, ...rest } = removeUndefined(data);
    const updatePayload: Record<string, unknown> = { ...rest };
    if (gameMode !== undefined) {
      updatePayload.gameMode = new Types.ObjectId(String(gameMode));
    }

    const updated = await this.challengeModel.findByIdAndUpdate(
      id,
      { $set: updatePayload },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throwNotFoundException('Challenge not found!', id);
    }
    return updated;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.challengeModel.deleteOne({ _id: id });
    if (!result.acknowledged || result.deletedCount !== 1) {
      throwNotFoundException('Challenge not found!', id);
    }
    return true;
  }

  async existsByGameMode(gameModeId: string): Promise<boolean> {
    return !!(await this.challengeModel.exists({
      gameMode: new Types.ObjectId(gameModeId),
    }));
  }
}
