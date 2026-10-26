import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  NotifProfile,
  NotifProfileDocument,
} from '../schemas/notif-profile.schema';
import {
  allCategoriesOn,
  FatigueState,
  NOTIF_CATEGORIES,
  NotifCategory,
  NotifPermission,
} from '../types/notif.types';

export type NotifProfileRow = MongoEntity<NotifProfile>;

@Injectable()
export class NotifProfileRepository {
  constructor(
    @InjectModel(NotifProfile.name)
    private readonly model: Model<NotifProfileDocument>,
  ) {}

  findByUser(userId: string): Promise<NotifProfileRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean<NotifProfileRow>();
  }

  findByUsers(userIds: string[]): Promise<NotifProfileRow[]> {
    return this.model
      .find({ userId: { $in: userIds.map((id) => new Types.ObjectId(id)) } })
      .lean<NotifProfileRow[]>();
  }

  /** Sets the given fields, creating the profile (all categories on) on first use. */
  async patch(
    userId: string,
    set: Record<string, unknown>,
    at: Date,
  ): Promise<NotifProfileRow> {
    const insert: Record<string, unknown> = {
      pushEnabled: true,
      categories: allCategoriesOn(),
      categoriesChangedAt: {},
      permission: NotifPermission.UNDETERMINED,
      fatigue: FatigueState.NORMAL,
      fatigueUntil: null,
      tzName: null,
      tzOffsetMin: null,
      tzCapturedAt: null,
      platform: null,
      createdAt: at,
    };
    // `set` holds whole top-level fields; one both set and inserted would
    // conflict ("path collision").
    for (const field of Object.keys(set)) delete insert[field];
    const row = await this.model
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        { $set: { ...set, updatedAt: at }, $setOnInsert: insert },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<NotifProfileRow>();
    return row;
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }

  /** Distinct device zones among the given Captains (scheduler buckets). */
  async zonesOf(userIds?: string[]): Promise<(string | null)[]> {
    const filter = userIds
      ? { userId: { $in: userIds.map((id) => new Types.ObjectId(id)) } }
      : {};
    return this.model.distinct('tzName', filter);
  }

  /** Opt-in base and per-category opt-outs (ADM-28b). */
  async categoryHealth(): Promise<{
    total: number;
    pushOn: number;
    granted: number;
    fatigued: number;
    off: Record<NotifCategory, number>;
  }> {
    const group: Record<string, unknown> = {
      _id: null,
      total: { $sum: 1 },
      pushOn: { $sum: { $cond: ['$pushEnabled', 1, 0] } },
      granted: {
        $sum: {
          $cond: [{ $eq: ['$permission', NotifPermission.GRANTED] }, 1, 0],
        },
      },
      fatigued: {
        $sum: { $cond: [{ $eq: ['$fatigue', FatigueState.THROTTLED] }, 1, 0] },
      },
    };
    for (const c of NOTIF_CATEGORIES) {
      group[`off_${c}`] = {
        $sum: { $cond: [{ $eq: [`$categories.${c}`, false] }, 1, 0] },
      };
    }
    const [row] = await this.model.aggregate<Record<string, number>>([
      { $group: group as PipelineStage.Group['$group'] },
    ]);
    const off = {} as Record<NotifCategory, number>;
    for (const c of NOTIF_CATEGORIES) off[c] = row?.[`off_${c}`] ?? 0;
    return {
      total: row?.total ?? 0,
      pushOn: row?.pushOn ?? 0,
      granted: row?.granted ?? 0,
      fatigued: row?.fatigued ?? 0,
      off,
    };
  }
}
