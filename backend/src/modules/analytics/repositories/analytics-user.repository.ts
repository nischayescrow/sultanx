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

export interface ExposureCountRow {
  expId: string;
  variant: string;
  day?: string;
  n: number;
}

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

  /**
   * EV-039 once-rule: adds the exposure only if this experiment is not on the
   * row yet (creates the row when the client has not reported). True when
   * this call added it.
   */
  async addExposure(
    userId: string,
    e: { expId: string; variant: string; at: Date },
  ): Promise<boolean> {
    const uid = new Types.ObjectId(userId);
    const filter = { userId: uid, 'exposures.expId': { $ne: e.expId } };
    try {
      const res = await this.model.updateOne(
        filter,
        {
          $push: { exposures: e },
          $setOnInsert: { uaSource: null, uaSourceAt: null, instances: [] },
        },
        { upsert: true },
      );
      return res.modifiedCount > 0 || res.upsertedCount > 0;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
      // The upsert hit the unique userId index: the row exists now, either
      // with this experiment (exposed before) or created at the same moment
      // by another experiment / the client report (Nischay review #3). Retry
      // as a plain update so this exposure is not lost.
      const res = await this.model.updateOne(filter, {
        $push: { exposures: e },
      });
      return res.modifiedCount > 0;
    }
  }

  /** BF16: the variant this Captain was exposed to in one experiment, or null. */
  async exposureOf(userId: string, expId: string): Promise<string | null> {
    const row = await this.model
      .findOne(
        { userId: new Types.ObjectId(userId), 'exposures.expId': expId },
        { 'exposures.$': 1 },
      )
      .lean<{ exposures?: { variant: string }[] }>();
    return row?.exposures?.[0]?.variant ?? null;
  }

  /** BF16 (Maulik §84): marks the first purchase after the exposure. True when written. */
  async markExposureBought(
    userId: string,
    expId: string,
    at: Date,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        userId: new Types.ObjectId(userId),
        exposures: { $elemMatch: { expId, boughtAt: null } },
      },
      { $set: { 'exposures.$.boughtAt': at } },
    );
    return res.modifiedCount > 0;
  }

  /** BF16 (Maulik §84): sets an analysis flag on the exposure. True when written. */
  async flagExposure(
    userId: string,
    expId: string,
    flag: string,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        userId: new Types.ObjectId(userId),
        exposures: { $elemMatch: { expId, flag: { $ne: flag } } },
      },
      { $set: { 'exposures.$.flag': flag } },
    );
    return res.modifiedCount > 0;
  }

  /** BF16 (Maulik §84): exposed Captains who bought, and those with `flag`. */
  async exposureFlagCounts(
    expId: string,
    flag: string,
  ): Promise<{ buyers: number; flagged: number }> {
    const [res] = await this.model.aggregate<{
      buyers: number;
      flagged: number;
    }>([
      { $match: { 'exposures.expId': expId } },
      { $unwind: '$exposures' },
      { $match: { 'exposures.expId': expId } },
      {
        $group: {
          _id: null,
          buyers: {
            $sum: {
              $cond: [{ $ifNull: ['$exposures.boughtAt', false] }, 1, 0],
            },
          },
          flagged: {
            $sum: { $cond: [{ $eq: ['$exposures.flag', flag] }, 1, 0] },
          },
        },
      },
    ]);
    return { buyers: res?.buyers ?? 0, flagged: res?.flagged ?? 0 };
  }

  /**
   * ADM-33 / 35: EV-039 rows per experiment and variant, all-time and per UTC
   * day from `since`. One row per Captain per experiment, so a count is a
   * count of distinct Captains (Q-A02).
   */
  async exposureCounts(
    expIds: string[],
    since: Date,
  ): Promise<{ totals: ExposureCountRow[]; daily: ExposureCountRow[] }> {
    if (expIds.length === 0) return { totals: [], daily: [] };
    // M26d: QA test accounts never count in an A/B report (Customer Support
    // #21: excluded from analytics). A handful of ids (partial index).
    const testIds = (
      await this.model.db
        .collection('users')
        .find({ isTestAccount: true }, { projection: { _id: 1 } })
        .toArray()
    ).map((row) => row._id);
    const [res] = await this.model.aggregate<{
      totals: { _id: { e: string; v: string }; n: number }[];
      daily: { _id: { e: string; v: string; d: string }; n: number }[];
    }>([
      {
        $match: {
          'exposures.expId': { $in: expIds },
          ...(testIds.length > 0 ? { userId: { $nin: testIds } } : {}),
        },
      },
      { $unwind: '$exposures' },
      { $match: { 'exposures.expId': { $in: expIds } } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: { e: '$exposures.expId', v: '$exposures.variant' },
                n: { $sum: 1 },
              },
            },
          ],
          daily: [
            { $match: { 'exposures.at': { $gte: since } } },
            {
              $group: {
                _id: {
                  e: '$exposures.expId',
                  v: '$exposures.variant',
                  d: {
                    $dateToString: {
                      format: '%Y-%m-%d',
                      date: '$exposures.at',
                      timezone: 'UTC',
                    },
                  },
                },
                n: { $sum: 1 },
              },
            },
          ],
        },
      },
    ]);
    return {
      totals: (res?.totals ?? []).map((r) => ({
        expId: r._id.e,
        variant: r._id.v,
        n: r.n,
      })),
      daily: (res?.daily ?? []).map((r) => ({
        expId: r._id.e,
        variant: r._id.v,
        day: r._id.d,
        n: r.n,
      })),
    };
  }

  deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    return this.model.deleteMany({ userId: new Types.ObjectId(userId) });
  }
}
