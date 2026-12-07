import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  LiveEventCalendarClaim,
  LiveEventMissionProgress,
  LiveEventSetPurchase,
  LiveEventState,
} from '../schemas/live-event-state.schema';

export type LiveEventStateRow = MongoEntity<LiveEventState>;

@Injectable()
export class LiveEventStateRepository {
  constructor(
    @InjectModel(LiveEventState.name)
    private readonly model: Model<LiveEventState>,
  ) {}

  private key(userId: string, eventId: string) {
    return { userId: new Types.ObjectId(userId), eventId };
  }

  find(userId: string, eventId: string): Promise<LiveEventStateRow | null> {
    return this.model.findOne(this.key(userId, eventId)).lean();
  }

  findMany(userId: string, eventIds: string[]): Promise<LiveEventStateRow[]> {
    if (eventIds.length === 0) return Promise.resolve([]);
    return this.model
      .find({ userId: new Types.ObjectId(userId), eventId: { $in: eventIds } })
      .lean();
  }

  /** The row, created empty on first use (upsert, so parallel calls make one). */
  async ensure(userId: string, eventId: string): Promise<LiveEventStateRow> {
    try {
      return await this.model
        .findOneAndUpdate(
          this.key(userId, eventId),
          { $setOnInsert: this.key(userId, eventId) },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
        )
        .lean<LiveEventStateRow>()
        .orFail();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        return this.model
          .findOne(this.key(userId, eventId))
          .lean<LiveEventStateRow>()
          .orFail();
      }
      throw error;
    }
  }

  /**
   * Records the claim of `claim.day` only when that day is not claimed yet and
   * nothing was claimed on `claim.dayKey` (one claim per day; a parallel claim loses).
   */
  async pushClaim(
    userId: string,
    eventId: string,
    claim: LiveEventCalendarClaim,
  ): Promise<boolean> {
    await this.ensure(userId, eventId);
    const res = await this.model.updateOne(
      {
        ...this.key(userId, eventId),
        // Day n once (it pays only on event day n), one claim per Riyadh day
        'calendar.day': { $ne: claim.day },
        'calendar.dayKey': { $ne: claim.dayKey },
      },
      { $push: { calendar: claim } },
    );
    return res.modifiedCount === 1;
  }

  /** Replaces the event-mission progress list (one Captain's match settle at a time). */
  async setMissions(
    userId: string,
    eventId: string,
    missions: LiveEventMissionProgress[],
  ): Promise<void> {
    await this.ensure(userId, eventId);
    await this.model.updateOne(this.key(userId, eventId), {
      $set: { missions },
    });
  }

  /** Marks a mission completed once; false when it already was. */
  async completeMission(
    userId: string,
    eventId: string,
    missionId: string,
    at: Date,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        ...this.key(userId, eventId),
        missions: { $elemMatch: { id: missionId, completedAt: null } },
      },
      { $set: { 'missions.$.completedAt': at } },
    );
    return res.modifiedCount === 1;
  }

  async setMissionBpxp(
    userId: string,
    eventId: string,
    missionId: string,
    bpxp: number | null,
  ): Promise<void> {
    await this.model.updateOne(
      { ...this.key(userId, eventId), 'missions.id': missionId },
      { $set: { 'missions.$.bpxp': bpxp } },
    );
  }

  /** Records the Event Set purchase once (inside the M17 transaction when given). */
  async applySet(
    userId: string,
    eventId: string,
    purchase: LiveEventSetPurchase,
    session?: ClientSession | null,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      { ...this.key(userId, eventId), set: null },
      { $set: { set: purchase } },
      { session: session ?? undefined },
    );
    return res.modifiedCount === 1;
  }

  /** The M17 order id on the recorded set (known only after `spend` returns). */
  async setOrderId(
    userId: string,
    eventId: string,
    key: string,
    orderId: string,
  ): Promise<void> {
    await this.model.updateOne(
      { ...this.key(userId, eventId), 'set.key': key },
      { $set: { 'set.orderId': orderId } },
    );
  }

  deleteByUserId(userId: string) {
    return this.model.deleteMany({ userId: new Types.ObjectId(userId) });
  }

  /** SET-14 data export (Legal Rule 2). */
  findForExport(userId: string): Promise<unknown[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .select({ _id: 0, userId: 0, __v: 0 })
      .lean();
  }
}
