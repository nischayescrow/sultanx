import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { SendSkipReason } from '../schemas/notification-send-log.schema';
import {
  NotificationSendLog,
  NotificationSendLogDocument,
} from '../schemas/notification-send-log.schema';

export type SendLogWrite = {
  userId: string;
  playerId: string;
  ntId: string | null;
  category: string | null;
  channel: string;
  campaignId: string;
  outcome: 'sent' | 'failed' | 'skipped';
  skipReason: SendSkipReason | null;
  firebaseCode: string | null;
  capExempt: boolean;
  isTest: boolean;
  at: Date;
};

export type RecentSend = {
  userId: string;
  ntId: string | null;
  at: Date;
  capExempt: boolean;
};

@Injectable()
export class NotificationSendLogRepository {
  constructor(
    @InjectModel(NotificationSendLog.name)
    private readonly logModel: Model<NotificationSendLogDocument>,
  ) {}

  async insertMany(rows: SendLogWrite[]): Promise<void> {
    if (!rows.length) return;
    await this.logModel.insertMany(
      rows.map((row) => ({
        ...row,
        userId: new Types.ObjectId(row.userId),
        campaignId: new Types.ObjectId(row.campaignId),
      })),
    );
  }

  async countNonExempt(userIds: string[], since: Date): Promise<number> {
    if (!userIds.length) return 0;
    return this.logModel.countDocuments({
      userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
      outcome: 'sent',
      isTest: { $ne: true },
      capExempt: { $ne: true },
      at: { $gte: since },
    });
  }

  async recentSent(userIds: string[], since: Date): Promise<RecentSend[]> {
    const rows = await this.logModel
      .find({
        userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
        outcome: 'sent',
        isTest: { $ne: true },
        at: { $gte: since },
      })
      .select({ userId: 1, ntId: 1, at: 1, capExempt: 1 })
      .lean<
        { userId: Types.ObjectId; ntId: string | null; at: Date; capExempt: boolean }[]
      >();

    return rows.map((row) => ({
      userId: String(row.userId),
      ntId: row.ntId ?? null,
      at: row.at,
      capExempt: row.capExempt === true,
    }));
  }

  async skippedForCampaign(campaignId: string): Promise<Record<string, number>> {
    const rows = await this.logModel.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          campaignId: new Types.ObjectId(campaignId),
          outcome: 'skipped',
        },
      },
      { $group: { _id: '$skipReason', count: { $sum: 1 } } },
    ]);
    const counts: Record<string, number> = {};
    for (const row of rows) counts[row._id ?? 'unknown'] = row.count;
    return counts;
  }

  async hasSkips(campaignId: string): Promise<boolean> {
    const row = await this.logModel.exists({
      campaignId: new Types.ObjectId(campaignId),
      outcome: 'skipped',
    });
    return !!row;
  }

  async categorySends(): Promise<{ category: string; sent: number }[]> {
    const rows = await this.logModel.aggregate<{ _id: string; sent: number }>([
      { $match: { outcome: 'sent', isTest: { $ne: true }, category: { $ne: null } } },
      { $group: { _id: '$category', sent: { $sum: 1 } } },
    ]);
    return rows.map((row) => ({ category: row._id, sent: row.sent }));
  }

  async quietHourSkips(): Promise<number> {
    return this.logModel.countDocuments({
      outcome: 'skipped',
      skipReason: 'quiet-hours',
      isTest: { $ne: true },
    });
  }
}
