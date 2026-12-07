import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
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

  /** Find Active By Id Or Null. */
  async findActiveByIdOrNull(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge> | null> {
    const query = this.challengeModel.findOne({
      _id: id,
      status: ChallengeStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge>> {
    const findDoc = await this.findActiveByIdOrNull(id, projection);
    if (!findDoc) {
      throw new NotFoundException('Challenge not found!');
    }
    return findDoc;
  }

  /** Queries records by By Code. */
  async findByCode(
    code: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Challenge>> {
    const query = this.challengeModel.findOne({
      code: code.trim().toUpperCase(),
      status: ChallengeStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throw new NotFoundException('Challenge not found!');
    }
    return findDoc;
  }

  /** Paginated or full list with optional Redis cache. */
  async findAllActive(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Challenge>[]; total: number }> {
    const skip = page * limit;
    const filter = { status: ChallengeStatus.ACTIVE };

    const query = this.challengeModel
      .find(filter)
      .sort({ code: 1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [total, data] = await Promise.all([
      this.challengeModel.countDocuments(filter),
      query.lean(),
    ]);

    return { data, total };
  }

  /** Paginated or full list with optional Redis cache. */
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
}
