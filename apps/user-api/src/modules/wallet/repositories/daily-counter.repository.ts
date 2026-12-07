import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  DailyCounter,
  DailyCounterDocument,
} from '../schemas/daily-counter.schema';

/** CAS attempts before giving up under heavy contention on one counter. */
const MAX_ATTEMPTS = 25;

@Injectable()
export class DailyCounterRepository {
  constructor(
    @InjectModel(DailyCounter.name)
    private readonly model: Model<DailyCounterDocument>,
  ) {}

  private filter(key: string, userId: string, dayKey: string) {
    return { key, userId: new Types.ObjectId(userId), dayKey };
  }

  async read(key: string, userId: string, dayKey: string): Promise<number> {
    const doc = await this.model
      .findOne(this.filter(key, userId, dayKey), { count: 1 })
      .lean<{ count: number }>();
    return doc?.count ?? 0;
  }

  /**
   * Takes up to `want` units without passing `cap` (compare-and-set on the
   * count, so parallel takers can never exceed the cap). Returns how many
   * units were taken and the day's total after the take.
   */
  async take(
    key: string,
    userId: string,
    dayKey: string,
    want: number,
    cap: number,
    session?: ClientSession,
  ): Promise<{ taken: number; total: number }> {
    const filter = this.filter(key, userId, dayKey);
    try {
      await this.model.updateOne(
        filter,
        { $setOnInsert: { count: 0 } },
        { upsert: true, session },
      );
    } catch (err) {
      // A parallel first take created the row.
      if ((err as { code?: number })?.code !== 11000) throw err;
    }

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const doc = await this.model
        .findOne(filter, { count: 1 })
        .session(session ?? null)
        .lean<{ count: number }>();
      const current = doc?.count ?? 0;
      const taken = Math.max(0, Math.min(want, cap - current));
      if (taken === 0) return { taken: 0, total: current };

      const updated = await this.model
        .findOneAndUpdate(
          { ...filter, count: current },
          { $inc: { count: taken } },
          { session, returnDocument: 'after' },
        )
        .lean<{ count: number }>();
      if (updated) return { taken, total: updated.count };
    }
    throw new ConflictException('Daily cap counter is busy, retry');
  }

  /** Adds `units` with no cap (e.g. the daily RC earned total); returns the day's total. */
  async add(
    key: string,
    userId: string,
    dayKey: string,
    units: number,
    session?: ClientSession,
  ): Promise<number> {
    const { total } = await this.take(
      key,
      userId,
      dayKey,
      units,
      Number.POSITIVE_INFINITY,
      session,
    );
    return total;
  }

  /** Undo a take whose grant could not be written (no-transaction path only). */
  async giveBack(
    key: string,
    userId: string,
    dayKey: string,
    units: number,
  ): Promise<void> {
    if (units <= 0) return;
    await this.model.updateOne(this.filter(key, userId, dayKey), {
      $inc: { count: -units },
    });
  }

  /** Account purge: every counter of the player, all keys and days. */
  async deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return { deletedCount: res.deletedCount };
  }
}
