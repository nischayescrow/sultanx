import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  InboxMessage,
  InboxMessageDocument,
} from '../schemas/inbox-message.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

export type InboxMessageRow = MongoEntity<InboxMessage>;

/** Not expired at `now` (TTL deletion runs about once a minute, so reads filter too). */
const live = (now: Date) => ({
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
});

@Injectable()
export class InboxMessageRepository {
  constructor(
    @InjectModel(InboxMessage.name)
    private readonly model: Model<InboxMessageDocument>,
  ) {}

  /**
   * Inserts the message unless (userId, dedupeKey) exists. Returns the stored
   * row and whether this call created it.
   */
  async insertOnce(
    doc: InboxMessage,
  ): Promise<{ row: InboxMessageRow; created: boolean }> {
    const filter = { userId: doc.userId, dedupeKey: doc.dedupeKey };
    const row: InboxMessageRow = { ...doc, _id: new Types.ObjectId() };
    try {
      // 'before' is null exactly when this call inserted the row.
      const existing = await this.model
        .findOneAndUpdate(
          filter,
          { $setOnInsert: row },
          { upsert: true, returnDocument: 'before' },
        )
        .lean<InboxMessageRow>();
      return existing
        ? { row: existing, created: false }
        : { row, created: true };
    } catch (err) {
      // Two writers raced on the unique index: the other one won.
      if ((err as { code?: number })?.code !== 11000) throw err;
      const row = await this.model.findOne(filter).lean<InboxMessageRow>();
      if (!row) throw err;
      return { row, created: false };
    }
  }

  list(
    userId: string,
    now: Date,
    opts: { before?: string; limit: number },
  ): Promise<InboxMessageRow[]> {
    const filter: Record<string, unknown> = {
      userId: new Types.ObjectId(userId),
      ...live(now),
    };
    if (opts.before) filter._id = { $lt: new Types.ObjectId(opts.before) };
    return this.model
      .find(filter)
      .sort({ _id: -1 })
      .limit(opts.limit)
      .lean<InboxMessageRow[]>();
  }

  countUnread(userId: string, now: Date): Promise<number> {
    return this.model.countDocuments({
      userId: new Types.ObjectId(userId),
      readAt: null,
      ...live(now),
    });
  }

  /** Marks the given (or all) unread messages read; returns how many changed. */
  async markRead(
    userId: string,
    now: Date,
    ids: string[] | 'all',
  ): Promise<number> {
    const filter: Record<string, unknown> = {
      userId: new Types.ObjectId(userId),
      readAt: null,
      ...live(now),
    };
    if (ids !== 'all') {
      filter._id = { $in: ids.map((id) => new Types.ObjectId(id)) };
    }
    const res = await this.model.updateMany(filter, { $set: { readAt: now } });
    return res.modifiedCount;
  }

  /** Account deletion (life-of-account retention ends with the account). */
  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
