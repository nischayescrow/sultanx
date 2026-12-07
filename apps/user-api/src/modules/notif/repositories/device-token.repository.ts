import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  DeviceToken,
  DeviceTokenDocument,
} from '../schemas/device-token.schema';
import { NotifPlatform } from '../types/notif.types';

export type DeviceTokenRow = MongoEntity<DeviceToken>;

@Injectable()
export class DeviceTokenRepository {
  constructor(
    @InjectModel(DeviceToken.name)
    private readonly model: Model<DeviceTokenDocument>,
  ) {}

  /** Registers or refreshes a token; a token seen on another account moves here. */
  async upsert(input: {
    userId: string;
    token: string;
    platform: NotifPlatform;
    appVersion: string | null;
    at: Date;
  }): Promise<void> {
    await this.model.updateOne(
      { token: input.token },
      {
        $set: {
          userId: new Types.ObjectId(input.userId),
          platform: input.platform,
          appVersion: input.appVersion,
          lastSeenAt: input.at,
        },
        $setOnInsert: { createdAt: input.at },
      },
      { upsert: true },
    );
  }

  async deleteOwn(userId: string, token: string): Promise<number> {
    const res = await this.model.deleteOne({
      userId: new Types.ObjectId(userId),
      token,
    });
    return res.deletedCount;
  }

  async deleteTokens(tokens: string[]): Promise<number> {
    if (tokens.length === 0) return 0;
    const res = await this.model.deleteMany({ token: { $in: tokens } });
    return res.deletedCount;
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }

  /** Stale sweep (Data Model: 90 days unseen). */
  async deleteUnseenSince(before: Date): Promise<number> {
    const res = await this.model.deleteMany({ lastSeenAt: { $lt: before } });
    return res.deletedCount;
  }

  findByUsers(userIds: string[]): Promise<DeviceTokenRow[]> {
    return this.model
      .find({ userId: { $in: userIds.map((id) => new Types.ObjectId(id)) } })
      .lean<DeviceTokenRow[]>();
  }

  /** Captains with at least one token, in id order (campaign fan-out). */
  async userIdsWithTokens(opts: {
    after?: string;
    limit: number;
    among?: string[];
  }): Promise<string[]> {
    const match: Record<string, unknown> = {};
    if (opts.among) {
      match.userId = { $in: opts.among.map((id) => new Types.ObjectId(id)) };
    }
    if (opts.after) {
      match.userId = {
        ...(match.userId ?? {}),
        $gt: new Types.ObjectId(opts.after),
      };
    }
    const rows = await this.model.aggregate<{ _id: Types.ObjectId }>([
      { $match: match },
      { $group: { _id: '$userId' } },
      { $sort: { _id: 1 } },
      { $limit: opts.limit },
    ]);
    return rows.map((r) => String(r._id));
  }

  countUsers(): Promise<number> {
    return this.model.distinct('userId').then((ids: unknown[]) => ids.length);
  }
}
