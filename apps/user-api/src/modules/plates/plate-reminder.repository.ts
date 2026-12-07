import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlateReminder,
  PlateReminderTarget,
} from './schemas/plate-reminder.schema';

export type PlateReminderRow = PlateReminder & { _id: Types.ObjectId };

/** "Remind me" rows for Drop Days and Crown auctions (Ashish Q15). */
@Injectable()
export class PlateReminderRepository {
  constructor(
    @InjectModel(PlateReminder.name)
    private readonly reminders: Model<PlateReminder>,
  ) {}

  /** Sets (or re-arms) the Captain's reminder; idempotent. True when it was not set before. */
  async set(
    userId: string,
    target: PlateReminderTarget,
    targetId: string,
    opensAt: Date,
  ): Promise<boolean> {
    const res = await this.reminders.updateOne(
      {
        userId: new Types.ObjectId(userId),
        target,
        targetId: new Types.ObjectId(targetId),
      },
      { $set: { opensAt, sentAt: null } },
      { upsert: true },
    );
    return res.upsertedCount === 1;
  }

  /** Clears an unsent reminder; idempotent. True when one was removed. */
  async clear(
    userId: string,
    target: PlateReminderTarget,
    targetId: string,
  ): Promise<boolean> {
    const res = await this.reminders.deleteOne({
      userId: new Types.ObjectId(userId),
      target,
      targetId: new Types.ObjectId(targetId),
      sentAt: null,
    });
    return res.deletedCount === 1;
  }

  /** The targets among `targetIds` the Captain has an unsent reminder on. */
  async remindedIds(
    userId: string,
    target: PlateReminderTarget,
    targetIds: string[],
  ): Promise<Set<string>> {
    const ids = targetIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return new Set();
    const rows = await this.reminders
      .find(
        {
          userId: new Types.ObjectId(userId),
          target,
          targetId: { $in: ids },
          sentAt: null,
        },
        { targetId: 1 },
      )
      .lean();
    return new Set(rows.map((r) => String(r.targetId)));
  }

  /** Unsent reminders whose target was due to open by `now`. */
  due(
    target: PlateReminderTarget,
    now: Date,
    limit: number,
  ): Promise<PlateReminderRow[]> {
    return this.reminders
      .find({ target, sentAt: null, opensAt: { $lte: now } })
      .sort({ opensAt: 1 })
      .limit(limit)
      .lean<PlateReminderRow[]>()
      .exec();
  }

  /** The target moved later: the reminder waits for the new start. */
  async reschedule(id: Types.ObjectId, opensAt: Date): Promise<void> {
    await this.reminders.updateOne(
      { _id: id, sentAt: null },
      { $set: { opensAt } },
    );
  }

  /** One sweep wins the send: true only for the caller that set `sentAt`. */
  async claim(id: Types.ObjectId, now: Date): Promise<boolean> {
    const res = await this.reminders.updateOne(
      { _id: id, sentAt: null },
      { $set: { sentAt: now } },
    );
    return res.modifiedCount === 1;
  }

  /** Account deletion: the Captain's reminders go. */
  async purge(userId: string): Promise<number> {
    const res = await this.reminders.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
