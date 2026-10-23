import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CampaignStatus,
  NotifCampaign,
  NotifCampaignDocument,
} from '../schemas/notif-campaign.schema';
import {
  NotifTemplate,
  NotifTemplateDocument,
  TemplateLocale,
  TemplateStatus,
} from '../schemas/notif-template.schema';
import {
  NotifTestDevice,
  NotifTestDeviceDocument,
} from '../schemas/test-device.schema';
import {
  NotifSchedMark,
  NotifSchedMarkDocument,
} from '../schemas/sched-mark.schema';

export type CampaignRow = MongoEntity<NotifCampaign>;
export type TemplateRow = MongoEntity<NotifTemplate>;
export type TestDeviceRow = MongoEntity<NotifTestDevice>;

@Injectable()
export class CampaignRepository {
  constructor(
    @InjectModel(NotifCampaign.name)
    private readonly model: Model<NotifCampaignDocument>,
  ) {}

  async create(doc: NotifCampaign): Promise<CampaignRow> {
    const row = await this.model.create(doc);
    return row.toObject();
  }

  findById(id: string): Promise<CampaignRow | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.model.findById(id).lean<CampaignRow>();
  }

  /** Optimistic update: only while the status is one of `from`. */
  update(
    id: Types.ObjectId,
    from: CampaignStatus[],
    set: Partial<NotifCampaign>,
    push?: Record<string, unknown>,
  ): Promise<CampaignRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, status: { $in: from } },
        { $set: set, ...(push ? { $push: push } : {}) },
        { returnDocument: 'after' },
      )
      .lean<CampaignRow>();
  }

  async incCounters(id: Types.ObjectId, inc: Record<string, number>) {
    const $inc: Record<string, number> = {};
    for (const [k, v] of Object.entries(inc)) {
      if (v) $inc[`counters.${k}`] = v;
    }
    if (Object.keys($inc).length)
      await this.model.updateOne({ _id: id }, { $inc });
  }

  async list(filter: {
    status?: CampaignStatus[];
    nt?: string;
    page: number;
    limit: number;
  }): Promise<{ rows: CampaignRow[]; total: number }> {
    const q: Record<string, unknown> = {};
    if (filter.status?.length) q.status = { $in: filter.status };
    if (filter.nt) q.nt = filter.nt;
    const [rows, total] = await Promise.all([
      this.model
        .find(q)
        .sort({ createdAt: -1 })
        .skip((filter.page - 1) * filter.limit)
        .limit(filter.limit)
        .lean<CampaignRow[]>(),
      this.model.countDocuments(q),
    ]);
    return { rows, total };
  }

  due(now: Date): Promise<CampaignRow[]> {
    return this.model
      .find({
        status: { $in: [CampaignStatus.SCHEDULED, CampaignStatus.RUNNING] },
        nextRunAt: { $ne: null, $lte: now },
      })
      .lean<CampaignRow[]>();
  }

  /** Campaigns with a run in [from, to) (ADM-24 calendar). */
  inRange(from: Date, to: Date): Promise<CampaignRow[]> {
    return this.model
      .find({
        status: {
          $in: [
            CampaignStatus.SCHEDULED,
            CampaignStatus.RUNNING,
            CampaignStatus.PAUSED,
            CampaignStatus.COMPLETED,
          ],
        },
        nextRunAt: {
          $gte: new Date(from.getTime() - 40 * 86_400_000),
          $lt: to,
        },
      })
      .lean<CampaignRow[]>();
  }

  /** Global kill switch: running/scheduled campaigns are paused too (Kill switch path). */
  async pauseAllActive(reason: string, at: Date): Promise<number> {
    const res = await this.model.updateMany(
      { status: { $in: [CampaignStatus.SCHEDULED, CampaignStatus.RUNNING] } },
      {
        $set: {
          status: CampaignStatus.PAUSED,
          pauseReason: reason,
          updatedAt: at,
        },
      },
    );
    return res.modifiedCount;
  }
}

@Injectable()
export class TemplateRepository {
  constructor(
    @InjectModel(NotifTemplate.name)
    private readonly model: Model<NotifTemplateDocument>,
  ) {}

  async latestVersion(nt: string, variant: string, locale: TemplateLocale) {
    const row = await this.model
      .findOne({ nt, variant, locale }, { version: 1 })
      .sort({ version: -1 })
      .lean<TemplateRow>();
    return row?.version ?? 0;
  }

  async create(doc: NotifTemplate): Promise<TemplateRow> {
    const row = await this.model.create(doc);
    return row.toObject();
  }

  findById(id: string): Promise<TemplateRow | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.model.findById(id).lean<TemplateRow>();
  }

  setStatus(
    id: Types.ObjectId,
    from: TemplateStatus[],
    set: Partial<NotifTemplate>,
  ): Promise<TemplateRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, status: { $in: from } },
        { $set: set },
        { returnDocument: 'after' },
      )
      .lean<TemplateRow>();
  }

  /** The approved version in use for (nt, variant, locale). */
  approved(
    nt: string,
    variant: string,
    locale: TemplateLocale,
  ): Promise<TemplateRow | null> {
    return this.model
      .findOne({ nt, variant, locale, status: TemplateStatus.APPROVED })
      .sort({ version: -1 })
      .lean<TemplateRow>();
  }

  list(filter: {
    nt?: string;
    status?: TemplateStatus;
  }): Promise<TemplateRow[]> {
    const q: Record<string, unknown> = {};
    if (filter.nt) q.nt = filter.nt;
    if (filter.status) q.status = filter.status;
    return this.model
      .find(q)
      .sort({ nt: 1, variant: 1, locale: 1, version: -1 })
      .limit(1000)
      .lean<TemplateRow[]>();
  }
}

@Injectable()
export class TestDeviceRepository {
  constructor(
    @InjectModel(NotifTestDevice.name)
    private readonly model: Model<NotifTestDeviceDocument>,
  ) {}

  list(): Promise<TestDeviceRow[]> {
    return this.model.find().sort({ createdAt: 1 }).lean<TestDeviceRow[]>();
  }

  count(): Promise<number> {
    return this.model.countDocuments();
  }

  async upsert(doc: NotifTestDevice): Promise<TestDeviceRow> {
    return await this.model
      .findOneAndUpdate(
        { userId: doc.userId },
        {
          $set: { label: doc.label },
          $setOnInsert: { createdBy: doc.createdBy, createdAt: doc.createdAt },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<TestDeviceRow>();
  }

  async remove(id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const res = await this.model.deleteOne({ _id: new Types.ObjectId(id) });
    return res.deletedCount > 0;
  }

  findByIds(ids: string[]): Promise<TestDeviceRow[]> {
    return this.model
      .find({
        _id: {
          $in: ids
            .filter((i) => Types.ObjectId.isValid(i))
            .map((i) => new Types.ObjectId(i)),
        },
      })
      .lean<TestDeviceRow[]>();
  }
}

@Injectable()
export class SchedMarkRepository {
  constructor(
    @InjectModel(NotifSchedMark.name)
    private readonly model: Model<NotifSchedMarkDocument>,
  ) {}

  /** True for the one caller that inserted `key`. */
  async claim(key: string, at: Date): Promise<boolean> {
    try {
      await this.model.create({ key, at });
      return true;
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return false;
      throw err;
    }
  }

  async has(key: string): Promise<boolean> {
    return (await this.model.countDocuments({ key })) > 0;
  }

  async release(key: string): Promise<void> {
    await this.model.deleteOne({ key });
  }
}
