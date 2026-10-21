import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  AntiCheatFlag,
  AntiCheatFlagDocument,
} from '../schemas/anti-cheat-flag.schema';

export type AntiCheatFlagFilter = {
  status?: string;
  level?: string;
  userId?: string;
  matchId?: string;
};

/** Read-only: flags are written by DriftGame's match validation. */
@Injectable()
export class AntiCheatFlagRepository {
  constructor(
    @InjectModel(AntiCheatFlag.name)
    private readonly model: Model<AntiCheatFlagDocument>,
  ) {}

  async search(filter: AntiCheatFlagFilter, limit: number, page: number) {
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.level) query.level = filter.level;
    if (filter.userId) query.userId = new Types.ObjectId(filter.userId);
    if (filter.matchId) query.matchId = new Types.ObjectId(filter.matchId);
    const [data, total] = await Promise.all([
      this.model
        .find(query)
        .sort({ createdAt: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean<MongoEntity<AntiCheatFlag>[]>(),
      this.model.countDocuments(query),
    ]);
    return { data, total };
  }

  countOpenByLevel() {
    return this.model.aggregate<{ _id: string; n: number }>([
      { $match: { status: 'open' } },
      { $group: { _id: '$level', n: { $sum: 1 } } },
    ]);
  }
}
