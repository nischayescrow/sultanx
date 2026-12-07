import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { throwNotFoundException } from '@/utils/notFoundException';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  CreateRankConfigDto,
  UpdateRankConfigDto,
} from '../dto/rank-config.dto';
import {
  RankConfig,
  RankConfigDocument,
  RankConfigStatus,
} from '../schemas/rank-config.schema';

@Injectable()
export class RankConfigRepository {
  constructor(
    @InjectModel(RankConfig.name)
    private readonly rankConfigModel: Model<RankConfigDocument>,
  ) {}

  async create(data: CreateRankConfigDto): Promise<RankConfigDocument> {
    const doc = new this.rankConfigModel(data);
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig>> {
    const query = this.rankConfigModel.findById(id);
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throwNotFoundException('Rank config not found!', id);
    }
    return findDoc;
  }

  async findByVersion(
    version: number,
  ): Promise<MongoEntity<RankConfig> | null> {
    return this.rankConfigModel.findOne({ version }).lean();
  }

  async findMaxVersion(): Promise<number> {
    const latest = await this.rankConfigModel
      .findOne({}, { version: 1 })
      .sort({ version: -1 })
      .lean();
    return latest?.version ?? 0;
  }

  async findActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig> | null> {
    const query = this.rankConfigModel.findOne({
      status: RankConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  async findAllActive(
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankConfig>[]> {
    const query = this.rankConfigModel.find({
      status: RankConfigStatus.ACTIVE,
    });
    if (projection) query.select(projection);
    return query.lean();
  }

  async deactivateOthers(exceptId?: string): Promise<void> {
    const filter: Record<string, unknown> = {
      status: RankConfigStatus.ACTIVE,
    };
    if (exceptId) {
      filter._id = { $ne: new Types.ObjectId(exceptId) };
    }
    await this.rankConfigModel.updateMany(filter, {
      $set: { status: RankConfigStatus.INACTIVE },
    });
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<RankConfig>[]; total: number }> {
    const skip = page * limit;
    const query = this.rankConfigModel
      .find({})
      .sort({ version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [total, data] = await Promise.all([
      this.rankConfigModel.countDocuments({}),
      query.lean(),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<RankConfig>[]; total: number }> {
    const skip = page * limit;
    const findQuery: Record<string, unknown>[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push({ _id: new Types.ObjectId(text) });
    }

    const statusMatch = Object.values(RankConfigStatus).find(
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
    const query = this.rankConfigModel
      .find(filter)
      .sort({ version: -1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [data, total] = await Promise.all([
      query.lean(),
      this.rankConfigModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: UpdateRankConfigDto,
  ): Promise<RankConfigDocument> {
    const updatePayload = removeUndefined(data);
    const updated = await this.rankConfigModel.findByIdAndUpdate(
      id,
      { $set: updatePayload },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throwNotFoundException('Rank config not found!', id);
    }
    return updated;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.rankConfigModel.deleteOne({ _id: id });
    if (!result.acknowledged || result.deletedCount !== 1) {
      throwNotFoundException('Rank config not found!', id);
    }
    return true;
  }
}
