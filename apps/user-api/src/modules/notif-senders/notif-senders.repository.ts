import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import {
  NotifReask,
  type NotifReaskDocument,
} from './schemas/notif-reask.schema';
import type { ProgressItem, WeeklyMission } from './notif-senders.rules';

export interface ActiveSeasonRow {
  seasonId: number;
  startDate: Date;
  endDate: Date | null;
  totalWeeks?: number;
}

export interface PassStateRow {
  userId: string;
  bpxp: number;
  tiersBought: number;
  premium: boolean;
  updatedAt: Date | null;
}

export interface ReaskAsk {
  at: Date;
  /** `first_daily_claim` (FTU-06), `first_auction_bid`, `first_sub`. */
  moment: string;
}

const oid = (id: string) => new Types.ObjectId(id);

/**
 * BF25: read-only views of other modules' collections (`seasons`,
 * `missions`, `mission-progress`, `battle_pass_states`, `gameOpenLog`,
 * `plate_bids`, `subscriptions`, `users`) and the one collection this
 * module owns, `notif_reasks` (permission asks per Captain).
 */
@Injectable()
export class NotifSendersRepository {
  constructor(
    @InjectConnection() private readonly db: Connection,
    @InjectModel(NotifReask.name)
    private readonly reasks: Model<NotifReaskDocument>,
  ) {}

  private col(name: string) {
    return this.db.collection(name);
  }

  activeSeason(): Promise<ActiveSeasonRow | null> {
    return this.col('seasons').findOne<ActiveSeasonRow>(
      { isActive: true },
      {
        sort: { startDate: -1 },
        projection: { seasonId: 1, startDate: 1, endDate: 1, totalWeeks: 1 },
      },
    );
  }

  /** Active weekly missions of `weeks` in the season. */
  async weeklyMissions(
    seasonId: number,
    weeks: number[],
  ): Promise<WeeklyMission[]> {
    const rows = await this.col('missions')
      .find(
        { seasonId, type: 'WEEKLY', isActive: true, week: { $in: weeks } },
        { projection: { missionId: 1, week: 1, target: 1, difficulty: 1 } },
      )
      .toArray();
    return rows.map((r) => ({
      missionId: r.missionId as number,
      week: r.week as number,
      target: r.target as number,
      difficulty: (r.difficulty as string) ?? 'EASY',
    }));
  }

  /** Captains with mission progress in the season, id order. */
  async progressPage(
    seasonId: number,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const f: Record<string, unknown> = { seasonId };
    if (after) f.userId = { $gt: oid(after) };
    const rows = await this.col('mission-progress')
      .find(f, { projection: { userId: 1 } })
      .sort({ userId: 1 })
      .limit(limit)
      .toArray();
    return rows.map((r) => String(r.userId));
  }

  /** Weekly progress items per Captain for the season. */
  async weeklyProgress(
    seasonId: number,
    userIds: string[],
  ): Promise<Map<string, ProgressItem[]>> {
    const rows = await this.col('mission-progress')
      .find(
        { seasonId, userId: { $in: userIds.map(oid) } },
        { projection: { userId: 1, progress: 1 } },
      )
      .toArray();
    const out = new Map<string, ProgressItem[]>();
    for (const r of rows) {
      const items = ((r.progress ?? []) as Record<string, unknown>[])
        .filter((p) => p.type === 'WEEKLY')
        .map((p) => ({
          missionId: p.missionId as number,
          count: (p.count as number) ?? 0,
          status: p.status as string,
        }));
      out.set(String(r.userId), items);
    }
    return out;
  }

  /** Battle Pass rows of a pass, id order. */
  async passStates(
    passId: string,
    after: string | null,
    limit: number,
  ): Promise<PassStateRow[]> {
    const f: Record<string, unknown> = { passId };
    if (after) f.userId = { $gt: oid(after) };
    const rows = await this.col('battle_pass_states')
      .find(f, {
        projection: {
          userId: 1,
          bpxp: 1,
          tiersBought: 1,
          premium: 1,
          updatedAt: 1,
        },
      })
      .sort({ userId: 1 })
      .limit(limit)
      .toArray();
    return rows.map(passRow);
  }

  async passState(
    userId: string,
    passId: string,
  ): Promise<PassStateRow | null> {
    const r = await this.col('battle_pass_states').findOne(
      { userId: oid(userId), passId },
      {
        projection: {
          userId: 1,
          bpxp: 1,
          tiersBought: 1,
          premium: 1,
          updatedAt: 1,
        },
      },
    );
    return r ? passRow(r) : null;
  }

  /** Captains who opened the app since `since`, id order (`gameOpenLog`). */
  async activeSince(
    since: Date,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const match: Record<string, unknown> = { lastOpenedAt: { $gte: since } };
    if (after) match.userId = { $gt: oid(after) };
    const rows = await this.col('gameOpenLog')
      .aggregate<{ _id: Types.ObjectId }>([
        { $match: match },
        { $group: { _id: '$userId' } },
        { $sort: { _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map((r) => String(r._id));
  }

  /** Last app open per Captain. */
  async lastOpened(userIds: string[]): Promise<Map<string, Date>> {
    const rows = await this.col('gameOpenLog')
      .aggregate<{ _id: Types.ObjectId; at: Date }>([
        { $match: { userId: { $in: userIds.map(oid) } } },
        { $group: { _id: '$userId', at: { $max: '$lastOpenedAt' } } },
      ])
      .toArray();
    return new Map(rows.map((r) => [String(r._id), r.at]));
  }

  /** The Captain's earliest plate bid / subscription; null when none. */
  async firstOf(kind: 'bid' | 'sub', userId: string): Promise<Date | null> {
    const r = await this.col(kind === 'bid' ? 'plate_bids' : 'subscriptions')
      .find({ userId: oid(userId) }, { projection: { createdAt: 1 } })
      .sort({ createdAt: 1 })
      .limit(1)
      .next();
    return (r?.createdAt as Date | undefined) ?? null;
  }

  async accountCreatedAt(userId: string): Promise<Date | null> {
    const r = await this.col('users').findOne(
      { _id: oid(userId) },
      { projection: { createdAt: 1 } },
    );
    return (r?.createdAt as Date | undefined) ?? null;
  }

  async asks(userId: string): Promise<ReaskAsk[]> {
    const r = await this.reasks
      .findOne({ userId: oid(userId) }, { asks: 1 })
      .lean<{ asks?: ReaskAsk[] }>();
    return (r?.asks ?? []).map((a) => ({
      at: new Date(a.at),
      moment: a.moment,
    }));
  }

  /**
   * Records one ask, once per Captain and moment: a retry or a race adds
   * nothing (the unique userId refuses a second insert). True when recorded.
   */
  async recordAsk(userId: string, ask: ReaskAsk): Promise<boolean> {
    try {
      const res = await this.reasks.updateOne(
        { userId: oid(userId), 'asks.moment': { $ne: ask.moment } },
        { $push: { asks: ask }, $setOnInsert: { userId: oid(userId) } },
        { upsert: true },
      );
      return res.modifiedCount + res.upsertedCount > 0;
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return false;
      throw err;
    }
  }
}

function passRow(r: Record<string, unknown>): PassStateRow {
  return {
    userId: String(r.userId),
    bpxp: (r.bpxp as number) ?? 0,
    tiersBought: (r.tiersBought as number) ?? 0,
    premium: r.premium === true,
    updatedAt: (r.updatedAt as Date | undefined) ?? null,
  };
}
