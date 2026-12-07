import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  InboxMessage,
  InboxMessageDocument,
} from '../../game-config/driftgame/inbox/schemas/inbox-message.schema';

export type InboxMessageRow = MongoEntity<InboxMessage>;

/** Same writes as DriftGame's InboxMessageRepository. */
@Injectable()
export class InboxRepository {
  constructor(
    @InjectModel(InboxMessage.name)
    private readonly model: Model<InboxMessageDocument>,
  ) {}

  /** Inserts once per (userId, dedupeKey); a repeat returns created=false. */
  async insertOnce(doc: InboxMessage): Promise<boolean> {
    const filter = { userId: doc.userId, dedupeKey: doc.dedupeKey };
    try {
      const existing = await this.model
        .findOneAndUpdate(
          filter,
          { $setOnInsert: { ...doc, _id: new Types.ObjectId() } },
          { upsert: true, returnDocument: 'before' },
        )
        .lean();
      return !existing;
    } catch (err) {
      if ((err as { code?: number })?.code !== 11000) throw err;
      return false;
    }
  }

  /** Newest first, including read and expired rows (support view). */
  listForUser(userId: string, limit: number): Promise<InboxMessageRow[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(limit)
      .lean<InboxMessageRow[]>();
  }

  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
