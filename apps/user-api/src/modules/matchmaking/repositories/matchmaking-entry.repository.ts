import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  MatchmakingEntry,
  MatchmakingEntryDocument,
} from '../schemas/matchmaking-entry.schema';
import type { QueueMode } from '../types/matchmaking.types';

export type QueueEntryRow = MongoEntity<MatchmakingEntry>;

/** Abandoned rows are removed by TTL this long after the last poll. */
const EXPIRE_AFTER_MS = 60 * 60_000;

const oid = (id: string) => new Types.ObjectId(id);

@Injectable()
export class MatchmakingEntryRepository {
  constructor(
    @InjectModel(MatchmakingEntry.name)
    private readonly model: Model<MatchmakingEntryDocument>,
  ) {}

  findByUser(userId: string): Promise<QueueEntryRow | null> {
    return this.model.findOne({ userId: oid(userId) }).lean<QueueEntryRow>();
  }

  /** Starts (or restarts) a search: one row per player. */
  async startSearch(
    userId: string,
    fields: {
      mode: QueueMode;
      mmr: number;
      pool: 'new' | 'open';
      poolMatches: number;
      car: string | null;
      now: Date;
      /** BF26 EX-005: excluded from queue tests (test / cheat-flagged). */
      abExcluded?: boolean;
      /** BF26 EX-005: the store country the queue test's geo fence checks. */
      abCountry?: string | null;
    },
  ): Promise<QueueEntryRow> {
    const { now, abExcluded, abCountry, ...rest } = fields;
    return this.model
      .findOneAndUpdate(
        { userId: oid(userId) },
        {
          $set: {
            ...rest,
            state: 'searching',
            abExcluded: abExcluded ?? false,
            abCountry: abCountry ?? null,
            queuedAt: now,
            lastSeenAt: now,
            matchId: null,
            fusionSession: null,
            requeued: false,
            removedCode: null,
            expireAt: new Date(now.getTime() + EXPIRE_AFTER_MS),
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<QueueEntryRow>();
  }

  /** Heartbeat (every poll). */
  async touch(userId: string, now: Date): Promise<void> {
    await this.model.updateOne(
      { userId: oid(userId) },
      {
        $set: {
          lastSeenAt: now,
          expireAt: new Date(now.getTime() + EXPIRE_AFTER_MS),
        },
      },
    );
  }

  async remove(userId: string): Promise<void> {
    await this.model.deleteOne({ userId: oid(userId) });
  }

  /** Searching Captains of a mode and pool polled since `since`. */
  countSearching(
    mode: QueueMode,
    pool: 'new' | 'open',
    since: Date,
  ): Promise<number> {
    return this.model
      .countDocuments({
        mode,
        pool,
        state: 'searching',
        lastSeenAt: { $gte: since },
      })
      .exec();
  }

  searching(mode: QueueMode): Promise<QueueEntryRow[]> {
    return this.model
      .find({ mode, state: 'searching' })
      .sort({ queuedAt: 1 })
      .lean<QueueEntryRow[]>();
  }

  /** Searching rows not polled since `before` (disconnected: no queue hold). */
  async dropSilent(before: Date): Promise<string[]> {
    const rows = await this.model
      .find({ state: 'searching', lastSeenAt: { $lt: before } }, { userId: 1 })
      .lean<{ _id: Types.ObjectId; userId: Types.ObjectId }[]>();
    if (rows.length === 0) return [];
    await this.model.deleteMany({
      _id: { $in: rows.map((r) => r._id) },
      state: 'searching',
      lastSeenAt: { $lt: before },
    });
    return rows.map((r) => String(r.userId));
  }

  /** Claims searching rows for one match; returns how many were claimed. */
  async claim(
    userIds: string[],
    mode: QueueMode,
    matchId: Types.ObjectId,
    fusionSession: string,
  ): Promise<number> {
    const res = await this.model.updateMany(
      { userId: { $in: userIds.map(oid) }, mode, state: 'searching' },
      {
        $set: {
          state: 'matched',
          matchId,
          fusionSession,
          requeued: false,
        },
      },
    );
    return res.modifiedCount;
  }

  /** Undoes a claim that could not form a match. */
  async unclaim(matchId: Types.ObjectId): Promise<void> {
    await this.model.updateMany(
      { matchId, state: 'matched' },
      { $set: { state: 'searching', matchId: null, fusionSession: null } },
    );
  }

  byMatch(matchId: Types.ObjectId): Promise<QueueEntryRow[]> {
    return this.model.find({ matchId }).lean<QueueEntryRow[]>();
  }

  /** Back to searching after a pre-start leave; the original queue time is kept. */
  async requeue(
    userIds: Types.ObjectId[],
    matchId: Types.ObjectId,
  ): Promise<void> {
    if (userIds.length === 0) return;
    await this.model.updateMany(
      { userId: { $in: userIds }, matchId, state: 'matched' },
      {
        $set: {
          state: 'searching',
          matchId: null,
          fusionSession: null,
          requeued: true,
        },
      },
    );
  }

  async removeMany(userIds: Types.ObjectId[]): Promise<void> {
    if (userIds.length === 0) return;
    await this.model.deleteMany({ userId: { $in: userIds } });
  }

  /** Matched rows (to reconcile with their match). */
  matchedIds(): Promise<Types.ObjectId[]> {
    return this.model.distinct('matchId', {
      state: 'matched',
      matchId: { $ne: null },
    });
  }

  /** LC-R4: every searching row of a switched-off mode becomes `removed`. */
  async removeMode(mode: QueueMode, code: string): Promise<string[]> {
    const rows = await this.model
      .find({ mode, state: 'searching' }, { userId: 1 })
      .lean<{ userId: Types.ObjectId }[]>();
    if (rows.length === 0) return [];
    await this.model.updateMany(
      { userId: { $in: rows.map((r) => r.userId) }, state: 'searching' },
      { $set: { state: 'removed', removedCode: code } },
    );
    return rows.map((r) => String(r.userId));
  }
}
