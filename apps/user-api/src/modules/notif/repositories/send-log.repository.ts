import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { SendLog, SendLogDocument } from '../schemas/send-log.schema';
import type { RecentPush } from '../notif-policy';
import {
  NotifCategory,
  SendOutcome,
  SuppressReason,
} from '../types/notif.types';

export type SendLogRow = MongoEntity<SendLog>;

const DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class SendLogRepository {
  constructor(
    @InjectModel(SendLog.name)
    private readonly model: Model<SendLogDocument>,
  ) {}

  /** Sent pushes of the last 8 days per Captain (caps, slot, dedupe). */
  async recentByUsers(
    userIds: string[],
    now: Date,
  ): Promise<Map<string, RecentPush[]>> {
    const rows = await this.model
      .find(
        {
          userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
          outcome: { $in: [SendOutcome.SENT, SendOutcome.PENDING] },
          isTest: false,
          at: { $gte: new Date(now.getTime() - 8 * DAY) },
        },
        {
          userId: 1,
          nt: 1,
          triggerRef: 1,
          at: 1,
          capExempt: 1,
          priorityBand: 1,
        },
      )
      .lean<SendLogRow[]>();
    const out = new Map<string, RecentPush[]>();
    for (const r of rows) {
      const key = String(r.userId);
      const list = out.get(key) ?? [];
      list.push({
        nt: r.nt,
        triggerRef: r.triggerRef ?? null,
        at: r.at,
        capExempt: r.capExempt,
        priorityBand: r.priorityBand,
      });
      out.set(key, list);
    }
    return out;
  }

  /**
   * Inserts the row that may send. Null when `claimKey` is already taken
   * (the same user + NT + trigger_ref sent or is sending): the dedupe key.
   */
  async claim(doc: SendLog): Promise<Types.ObjectId | null> {
    try {
      const row = await this.model.create(doc);
      return row._id;
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return null;
      throw err;
    }
  }

  async insertMany(docs: SendLog[]): Promise<void> {
    if (docs.length) await this.model.insertMany(docs, { ordered: false });
  }

  async finish(
    id: Types.ObjectId,
    set: {
      outcome: SendOutcome;
      delivered: number;
      errorCodes: string[];
      attempts: number;
      releaseClaim: boolean;
    },
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id },
      {
        $set: {
          outcome: set.outcome,
          delivered: set.delivered,
          errorCodes: set.errorCodes,
          attempts: set.attempts,
        },
        ...(set.releaseClaim ? { $unset: { claimKey: 1 } } : {}),
      },
    );
  }

  findById(id: string): Promise<SendLogRow | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.model.findById(id).lean<SendLogRow>();
  }

  /** The last push (any outcome) per category: SET-07 examples. */
  async lastPerCategory(
    userId: string,
  ): Promise<Partial<Record<NotifCategory, SendLogRow>>> {
    const rows = await this.model.aggregate<{
      _id: NotifCategory;
      row: SendLogRow;
    }>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          isTest: false,
          title: { $ne: null },
        },
      },
      { $sort: { at: -1 } },
      { $group: { _id: '$category', row: { $first: '$$ROOT' } } },
    ]);
    const out: Partial<Record<NotifCategory, SendLogRow>> = {};
    for (const r of rows) out[r._id] = r.row;
    return out;
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }

  /** Counts per outcome / suppress reason (campaign monitor, scorecards). */
  async countsFor(match: Record<string, unknown>): Promise<{
    outcomes: Record<string, number>;
    reasons: Record<string, number>;
    delivered: number;
    variants: Record<string, Record<string, number>>;
    /** BF34b #14 (N-16): suppress reasons per variant. */
    variantReasons: Record<string, Record<string, number>>;
  }> {
    const rows = await this.model.aggregate<{
      _id: { o: string; r: string | null; v: string | null };
      n: number;
      d: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: { o: '$outcome', r: '$suppressReason', v: '$variant' },
          n: { $sum: 1 },
          d: { $sum: '$delivered' },
        },
      },
    ]);
    const outcomes: Record<string, number> = {};
    const reasons: Record<string, number> = {};
    const variants: Record<string, Record<string, number>> = {};
    const variantReasons: Record<string, Record<string, number>> = {};
    let delivered = 0;
    for (const r of rows) {
      outcomes[r._id.o] = (outcomes[r._id.o] ?? 0) + r.n;
      if (r._id.r) reasons[r._id.r] = (reasons[r._id.r] ?? 0) + r.n;
      const v = r._id.v ?? 'A';
      variants[v] ??= {};
      variants[v][r._id.o] = (variants[v][r._id.o] ?? 0) + r.n;
      if (r._id.r) {
        variantReasons[v] ??= {};
        variantReasons[v][r._id.r] = (variantReasons[v][r._id.r] ?? 0) + r.n;
      }
      delivered += r.d;
    }
    return { outcomes, reasons, delivered, variants, variantReasons };
  }

  /** Sends per category today (ADM-26). */
  async sentByCategorySince(since: Date): Promise<Record<string, number>> {
    const rows = await this.model.aggregate<{ _id: string; n: number }>([
      {
        $match: {
          outcome: SendOutcome.SENT,
          isTest: false,
          at: { $gte: since },
        },
      },
      { $group: { _id: '$category', n: { $sum: 1 } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }

  /** Sends per minute since `since` (ADM-25 chart). */
  async perMinute(since: Date): Promise<{ minute: string; sent: number }[]> {
    const rows = await this.model.aggregate<{ _id: string; n: number }>([
      {
        $match: {
          outcome: SendOutcome.SENT,
          isTest: false,
          at: { $gte: since },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%dT%H:%M', date: '$at' } },
          n: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((r) => ({ minute: r._id, sent: r.n }));
  }

  /**
   * Marketing-class pushes sent in quiet hours (should be zero, ADM-28b).
   * Transactional pushes are sent at once, quiet hours or not (Rules #7).
   */
  countQuietViolations(
    since: Date,
    start: number,
    end: number,
  ): Promise<number> {
    const inQuiet =
      start < end
        ? { localMinute: { $gte: start, $lt: end } }
        : {
            $or: [
              { localMinute: { $gte: start } },
              { localMinute: { $lt: end } },
            ],
          };
    return this.model.countDocuments({
      outcome: SendOutcome.SENT,
      isTest: false,
      capExempt: { $ne: true },
      at: { $gte: since },
      localMinute: { $ne: null },
      ...inQuiet,
    });
  }

  /** Opt-out suppressions per category since `since` (ADM-28b trend). */
  /**
   * BF34b #14 (N-18): sends held by `reason` per category per 7-day bucket,
   * oldest first; bucket i covers [since + 7i days, since + 7(i+1) days).
   */
  async suppressedByCategoryWeekly(
    reason: SuppressReason,
    since: Date,
    weeks: number,
  ): Promise<Record<string, number[]>> {
    const rows = await this.model.aggregate<{
      _id: { c: string; w: number };
      n: number;
    }>([
      { $match: { suppressReason: reason, at: { $gte: since } } },
      {
        $group: {
          _id: {
            c: '$category',
            w: {
              $floor: {
                $divide: [{ $subtract: ['$at', since] }, 7 * 86_400_000],
              },
            },
          },
          n: { $sum: 1 },
        },
      },
    ]);
    const out: Record<string, number[]> = {};
    for (const r of rows) {
      if (r._id.w < 0 || r._id.w >= weeks) continue;
      out[r._id.c] ??= new Array<number>(weeks).fill(0);
      out[r._id.c][r._id.w] += r.n;
    }
    return out;
  }

  async suppressedByCategory(
    reason: SuppressReason,
    since: Date,
  ): Promise<Record<string, number>> {
    const rows = await this.model.aggregate<{ _id: string; n: number }>([
      { $match: { suppressReason: reason, at: { $gte: since } } },
      { $group: { _id: '$category', n: { $sum: 1 } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id, r.n]));
  }
}
