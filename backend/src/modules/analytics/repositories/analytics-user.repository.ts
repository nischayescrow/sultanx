import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import type { DevicePlatform } from '@/modules/user/schemas/user.schema';
import {
  ANALYTICS_MAX_INSTANCES,
  AnalyticsUser,
  type UaSource,
} from '../schemas/analytics-user.schema';

export type AnalyticsUserRow = MongoEntity<AnalyticsUser>;

export interface AnalyticsReport {
  appInstanceId: string;
  platform: DevicePlatform;
  uaSource: UaSource | null;
  at: Date;
}

@Injectable()
export class AnalyticsUserRepository {
  constructor(
    @InjectModel(AnalyticsUser.name)
    private readonly model: Model<AnalyticsUser>,
  ) {}

  find(userId: string): Promise<AnalyticsUserRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean<AnalyticsUserRow>();
  }

  /**
   * One atomic upsert: the reported install moves to the front (newest
   * first, at most ANALYTICS_MAX_INSTANCES), and `uaSource` is written only
   * while it is still empty. Returns the row as it was before (null = new).
   */
  async report(
    userId: string,
    r: AnalyticsReport,
  ): Promise<AnalyticsUserRow | null> {
    const instance = {
      appInstanceId: r.appInstanceId,
      platform: r.platform,
      seenAt: r.at,
    };
    const hadSource = { $ne: [{ $ifNull: ['$uaSource', null] }, null] };
    return this.model
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        [
          {
            $set: {
              instances: {
                $slice: [
                  {
                    $concatArrays: [
                      { $literal: [instance] },
                      {
                        $filter: {
                          input: { $ifNull: ['$instances', []] },
                          cond: {
                            $ne: ['$$this.appInstanceId', r.appInstanceId],
                          },
                        },
                      },
                    ],
                  },
                  ANALYTICS_MAX_INSTANCES,
                ],
              },
              uaSource: { $cond: [hadSource, '$uaSource', r.uaSource] },
              uaSourceAt: {
                $cond: [
                  hadSource,
                  '$uaSourceAt',
                  r.uaSource === null ? null : r.at,
                ],
              },
              createdAt: { $ifNull: ['$createdAt', r.at] },
              updatedAt: r.at,
            },
          },
        ],
        {
          upsert: true,
          returnDocument: 'before',
          timestamps: false,
          updatePipeline: true,
        },
      )
      .lean<AnalyticsUserRow>();
  }

  deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    return this.model.deleteMany({ userId: new Types.ObjectId(userId) });
  }
}
