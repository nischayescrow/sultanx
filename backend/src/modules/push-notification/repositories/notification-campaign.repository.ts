import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  NotificationCampaign,
  NotificationCampaignDocument,
  PushCampaignStatus,
  PushFailure,
} from '../schemas/notification-campaign.schema';

export type CampaignRecord = NotificationCampaign & {
  _id: Types.ObjectId;
};

@Injectable()
export class NotificationCampaignRepository {
  constructor(
    @InjectModel(NotificationCampaign.name)
    private readonly campaignModel: Model<NotificationCampaignDocument>,
  ) {}

  async create(
    data: Partial<NotificationCampaign> & { idempotencyKey: string },
  ): Promise<CampaignRecord> {
    const created = await this.campaignModel.create(data);
    return created.toObject() as CampaignRecord;
  }

  async findById(id: string): Promise<CampaignRecord | null> {
    return this.campaignModel.findById(id).lean<CampaignRecord>();
  }

  async countTestsSince(adminId: string, since: Date): Promise<number> {
    return this.campaignModel.countDocuments({
      isTest: true,
      createdBy: new Types.ObjectId(adminId),
      createdAt: { $gte: since },
    });
  }

  async listInScheduleRange(from: Date, to: Date): Promise<CampaignRecord[]> {
    return this.campaignModel
      .find({
        scheduledAt: { $gte: from, $lt: to },
        status: {
          $in: [
            PushCampaignStatus.SCHEDULED,
            PushCampaignStatus.IN_REVIEW,
            PushCampaignStatus.SENDING,
          ],
        },
      })
      .sort({ scheduledAt: 1 })
      .lean<CampaignRecord[]>();
  }

  async countScheduledInRange(from: Date, to: Date, exceptId?: string): Promise<number> {
    const filter: Record<string, unknown> = {
      scheduledAt: { $gte: from, $lt: to },
      status: {
        $in: [PushCampaignStatus.SCHEDULED, PushCampaignStatus.IN_REVIEW],
      },
      isTest: { $ne: true },
    };
    if (exceptId) filter._id = { $ne: exceptId };
    return this.campaignModel.countDocuments(filter);
  }

  async recentMeasured(limit: number): Promise<CampaignRecord[]> {
    return this.campaignModel
      .find({
        isTest: { $ne: true },
        status: {
          $in: [
            PushCampaignStatus.SENDING,
            PushCampaignStatus.SENT,
            PushCampaignStatus.FAILED,
          ],
        },
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<CampaignRecord[]>();
  }

  async markFallbackZone(id: string): Promise<void> {
    await this.campaignModel.updateOne(
      { _id: id },
      { $set: { usedFallbackZone: true } },
    );
  }

  async listRunning(): Promise<CampaignRecord[]> {
    return this.campaignModel
      .find({
        isTest: { $ne: true },
        status: {
          $in: [PushCampaignStatus.SCHEDULED, PushCampaignStatus.SENDING],
        },
      })
      .sort({ scheduledAt: 1, createdAt: -1 })
      .limit(100)
      .lean<CampaignRecord[]>();
  }

  async setPaused(id: string, paused: boolean): Promise<CampaignRecord | null> {
    return this.campaignModel
      .findOneAndUpdate(
        {
          _id: id,
          status: {
            $in: [PushCampaignStatus.SCHEDULED, PushCampaignStatus.SENDING],
          },
          paused: paused ? { $ne: true } : true,
        },
        {
          $set: paused
            ? { paused: true, cancelRequested: true, lockedAt: null }
            : { paused: false, cancelRequested: false },
        },
        { returnDocument: 'after' },
      )
      .lean<CampaignRecord>();
  }

  async reschedule(id: string, scheduledAt: Date): Promise<CampaignRecord | null> {
    return this.campaignModel
      .findOneAndUpdate(
        {
          _id: id,
          scheduledAt: { $ne: null },
          status: {
            $in: [PushCampaignStatus.SCHEDULED, PushCampaignStatus.IN_REVIEW],
          },
        },
        {
          $set: {
            status: PushCampaignStatus.IN_REVIEW,
            scheduledAt,
            approvedBy: null,
            approvedAt: null,
            reviewComment: null,
            paused: false,
            cancelRequested: false,
          },
        },
        { returnDocument: 'after' },
      )
      .lean<CampaignRecord>();
  }

  async findByIdempotencyKey(key: string): Promise<CampaignRecord | null> {
    return this.campaignModel
      .findOne({ idempotencyKey: key })
      .lean<CampaignRecord>();
  }

  async search(
    text: string | undefined,
    status: number | undefined,
    limit: number,
    page: number,
  ): Promise<{ data: CampaignRecord[]; total: number }> {
    const filter: Record<string, unknown> = {};
    const trimmed = text?.trim();

    if (trimmed) {
      const safe = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { titleEn: { $regex: safe, $options: 'i' } },
        { audienceLabel: { $regex: safe, $options: 'i' } },
      ];
    }

    if (status !== undefined && !Number.isNaN(status)) {
      filter.status = status;
    }

    const [data, total] = await Promise.all([
      this.campaignModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean<CampaignRecord[]>(),
      this.campaignModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async updateById(
    id: string,
    data: Partial<NotificationCampaign>,
  ): Promise<CampaignRecord | null> {
    return this.campaignModel
      .findByIdAndUpdate(id, data, { returnDocument: 'after' })
      .lean<CampaignRecord>();
  }

  async updateIfStatus(
    id: string,
    status: PushCampaignStatus,
    data: Partial<NotificationCampaign>,
  ): Promise<CampaignRecord | null> {
    return this.campaignModel
      .findOneAndUpdate(
        { _id: id, status },
        { $set: data },
        { returnDocument: 'after' },
      )
      .lean<CampaignRecord>();
  }

  async markDraftReady(
    id: string,
    data: Partial<NotificationCampaign>,
  ): Promise<CampaignRecord | null> {
    return this.campaignModel
      .findOneAndUpdate(
        { _id: id, status: PushCampaignStatus.DRAFT },
        { $set: data },
        { returnDocument: 'after' },
      )
      .lean<CampaignRecord>();
  }

  async claimNext(staleBefore: Date): Promise<CampaignRecord | null> {
    const now = new Date();
    return this.campaignModel
      .findOneAndUpdate(
        {
          cancelRequested: { $ne: true },
          $or: [
            {
              status: PushCampaignStatus.SCHEDULED,
              scheduledAt: { $lte: now },
            },
            {
              status: PushCampaignStatus.SENDING,
              $or: [{ lockedAt: null }, { lockedAt: { $lte: staleBefore } }],
            },
          ],
        },
        { $set: { status: PushCampaignStatus.SENDING, lockedAt: now } },
        { sort: { scheduledAt: 1, createdAt: 1 }, returnDocument: 'after' },
      )
      .lean<CampaignRecord>();
  }

  async applyBatch(
    id: string,
    batch: {
      lastUserId: string;
      success: number;
      failure: number;
      targeted: number;
      failures: PushFailure[];
    },
  ): Promise<void> {
    const update: Record<string, unknown> = {
      $set: {
        lastUserId: new Types.ObjectId(batch.lastUserId),
        lockedAt: new Date(),
      },
      $inc: {
        successCount: batch.success,
        failureCount: batch.failure,
        targetedCount: batch.targeted,
      },
    };

    if (batch.failures.length) {
      update.$push = {
        failures: { $each: batch.failures, $slice: -200 },
      };
    }

    await this.campaignModel.updateOne({ _id: id }, update);
  }

  async advance(id: string, lastUserId: string): Promise<void> {
    await this.campaignModel.updateOne(
      { _id: id },
      {
        $set: {
          lastUserId: new Types.ObjectId(lastUserId),
          lockedAt: new Date(),
        },
      },
    );
  }

  async unlock(id: string): Promise<void> {
    await this.campaignModel.updateOne({ _id: id }, { $set: { lockedAt: null } });
  }

  async scheduleNext(id: string, scheduledAt: Date): Promise<void> {
    await this.campaignModel.updateOne(
      { _id: id },
      {
        $set: {
          status: PushCampaignStatus.SCHEDULED,
          scheduledAt,
          sentAt: new Date(),
          lockedAt: null,
          paused: false,
          cancelRequested: false,
          lastUserId: null,
          targetedCount: 0,
          successCount: 0,
          failureCount: 0,
          failures: [],
          errorMessage: null,
        },
      },
    );
  }

  async finish(
    id: string,
    status: PushCampaignStatus,
    errorMessage: string | null,
  ): Promise<void> {
    await this.campaignModel.updateOne(
      { _id: id },
      {
        $set: {
          status,
          errorMessage,
          sentAt: new Date(),
          lockedAt: null,
          paused: false,
        },
      },
    );
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.campaignModel.deleteOne({
      _id: id,
      status: { $ne: PushCampaignStatus.SENDING },
    });
    return result.deletedCount === 1;
  }

  async requestCancel(id: string, closeNow: boolean): Promise<CampaignRecord | null> {
    const update: Record<string, unknown> = { cancelRequested: true };
    if (closeNow) {
      update.status = PushCampaignStatus.CANCELLED;
      update.lockedAt = null;
      update.paused = false;
    }

    return this.campaignModel
      .findOneAndUpdate(
        {
          _id: id,
          status: {
            $in: [
              PushCampaignStatus.DRAFT,
              PushCampaignStatus.IN_REVIEW,
              PushCampaignStatus.SCHEDULED,
              PushCampaignStatus.SENDING,
            ],
          },
        },
        { $set: update },
        { returnDocument: 'after' },
      )
      .lean<CampaignRecord>();
  }
}
