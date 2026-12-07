import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { DEFAULT_PLATE_ASSET_ID } from '@/modules/catalog/catalog.data';
import type { PlateSource } from '@/modules/plates/schemas/plate.schema';

/** BF15b · NT-020: plates a Captain bought (shop, Drop Day) or won (Crown auction). */
export const BOUGHT_OR_WON_PLATE_SOURCES: readonly PlateSource[] = [
  'plate_shop',
  'edition_drop',
  'crown_auction',
];
/** The shared default plate 4235: never a sign of plate interest. */
const DEFAULT_PLATE_NO = DEFAULT_PLATE_ASSET_ID;
import {
  normalizeSubscriptionKind,
  subStatusOf,
  type SubscriptionKind,
} from '@/modules/config/keys/subscriptions.schema';
import { ENTITLED_STATES } from '@/modules/iap/schemas/subscription.schema';
import { inSubStatusSegment } from '../notif-segments';

const DAY = 24 * 60 * 60 * 1000;

export interface SeasonRow {
  seasonId: number;
  startDate: Date;
  endDate: Date;
  isActive: boolean;
}

/**
 * Read-only views of other modules' collections for the scheduler and the
 * segment counts. The notif module is imported by the event sources
 * (auctions, friends, crews, Prosperity), so it cannot import their modules
 * back; it never writes these collections. Collection names are pinned by
 * the owners' schemas: `seasons`, `player-rank-state`, `player-rank`,
 * `match-player-data`, `daily_counters`, `gameOpenLog`, `plate_auctions`,
 * `plate_escrows`, `subscriptions`, `users`.
 */
/**
 * Segment paging cursor: the last id of the previous page, or `{ only }` to
 * test one Captain (BF34b #5, popup audience by segment).
 */
export type SegmentCursor = string | null | { only: string };

function idAfter(cursor: string | { only: string }) {
  if (typeof cursor === 'string') return { $gt: new Types.ObjectId(cursor) };
  return Types.ObjectId.isValid(cursor.only)
    ? new Types.ObjectId(cursor.only)
    : { $in: [] };
}

@Injectable()
export class NotifSourcesRepository {
  constructor(@InjectConnection() private readonly db: Connection) {}

  private col(name: string) {
    return this.db.collection(name);
  }

  /** The active season, else the latest one that started. */
  async currentSeason(now: Date): Promise<SeasonRow | null> {
    const active = await this.col('seasons').findOne<SeasonRow>(
      { isActive: true },
      { sort: { startDate: -1 } },
    );
    if (active) return active;
    return this.col('seasons').findOne<SeasonRow>(
      { startDate: { $lte: now } },
      { sort: { startDate: -1 } },
    );
  }

  /** The latest season that ended at or before `now`. */
  lastEndedSeason(now: Date): Promise<SeasonRow | null> {
    return this.col('seasons').findOne<SeasonRow>(
      { endDate: { $lte: now } },
      { sort: { endDate: -1 } },
    );
  }

  /** Captains who played a ranked match in the season (NT-008, NT-034). */
  async rankedPlayers(
    seasonId: number,
    after: string | null,
    limit: number,
  ): Promise<{ userId: string; rank: number }[]> {
    const filter: Record<string, unknown> = {
      seasonId,
      lastRankedMatchAt: { $ne: null },
    };
    if (after) filter.userId = { $gt: new Types.ObjectId(after) };
    const rows = await this.col('player-rank-state')
      .find(filter, { projection: { userId: 1, rank: 1 } })
      .sort({ userId: 1 })
      .limit(limit)
      .toArray();
    return rows.map((r) => ({
      userId: String(r.userId),
      rank: Number(r.rank ?? 0),
    }));
  }

  /** Rank number → English display name (rank names are never translated). */
  async rankNames(): Promise<Map<number, string>> {
    const rows = await this.col('player-rank')
      .find({}, { projection: { rank: 1, displayName: 1 } })
      .toArray();
    return new Map(
      rows.map((r) => [
        Number(r.rank),
        String((r.displayName as { en?: string } | null)?.en ?? r.rank),
      ]),
    );
  }

  /** Online-match wins (1st place) between `from` and `to`. */
  async winsBetween(
    userIds: string[],
    from: Date,
    to: Date,
  ): Promise<Map<string, number>> {
    const rows = await this.col('match-player-data')
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        {
          $match: {
            userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
            roomType: 0,
            position: 1,
            settled: true,
            createdAt: { $gte: from, $lt: to },
          },
        },
        { $group: { _id: '$userId', n: { $sum: 1 } } },
      ])
      .toArray();
    return new Map(rows.map((r) => [String(r._id), r.n]));
  }

  /** RC earned per Captain over Riyadh day keys (`daily_counters` rc_earned). */
  async rcEarned(
    dayKeys: string[],
    after: string | null,
    limit: number,
  ): Promise<{ userId: string; rc: number }[]> {
    const match: Record<string, unknown> = {
      key: 'rc_earned',
      dayKey: { $in: dayKeys },
    };
    if (after) match.userId = { $gt: new Types.ObjectId(after) };
    const rows = await this.col('daily_counters')
      .aggregate<{ _id: Types.ObjectId; rc: number }>([
        { $match: match },
        { $group: { _id: '$userId', rc: { $sum: '$count' } } },
        { $match: { rc: { $gte: 1 } } },
        { $sort: { _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map((r) => ({ userId: String(r._id), rc: r.rc }));
  }

  /** Last app open per Captain (`gameOpenLog`). */
  async lastOpened(userIds: string[]): Promise<Map<string, Date>> {
    const rows = await this.col('gameOpenLog')
      .aggregate<{ _id: Types.ObjectId; at: Date }>([
        {
          $match: {
            userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
          },
        },
        { $group: { _id: '$userId', at: { $max: '$lastOpenedAt' } } },
      ])
      .toArray();
    return new Map(rows.map((r) => [String(r._id), r.at]));
  }

  /** Captains who opened the app since `since` (Treasury "All actives"). */
  async activeSince(
    since: Date,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const match: Record<string, unknown> = { lastOpenedAt: { $gte: since } };
    if (after) match.userId = { $gt: new Types.ObjectId(after) };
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

  /** Live auctions ending in (from, to] (NT-018 T-1h). */
  async auctionsEndingBetween(
    from: Date,
    to: Date,
  ): Promise<{ id: string; plate: string; endsAt: Date; topBid: number }[]> {
    const rows = await this.col('plate_auctions')
      .find(
        { status: 'live', endsAt: { $gt: from, $lte: to } },
        { projection: { display: 1, endsAt: 1, currentHighestBid: 1 } },
      )
      .toArray();
    return rows.map((r) => ({
      id: String(r._id),
      plate: String(r.display ?? ''),
      endsAt: r.endsAt as Date,
      topBid: Number(r.currentHighestBid ?? 0),
    }));
  }

  /**
   * BF15 · NT-020: Crown / 2-digit auctions whose VIP early window is open
   * now (Number Plate Economy #17: `startsAt` ≤ now < `vipUntil`).
   */
  async vipWindowsOpen(now: Date): Promise<
    {
      id: string;
      plate: string;
      kind: string;
      number: string;
      startsAt: Date;
      vipUntil: Date;
    }[]
  > {
    const rows = await this.col('plate_auctions')
      .find(
        {
          status: { $in: ['scheduled', 'live'] },
          startsAt: { $lte: now },
          vipUntil: { $gt: now },
        },
        {
          projection: {
            display: 1,
            kind: 1,
            number: 1,
            startsAt: 1,
            vipUntil: 1,
          },
        },
      )
      .toArray();
    return rows.map((r) => ({
      id: String(r._id),
      plate: String(r.display ?? ''),
      kind: String(r.kind ?? ''),
      number: String(r.number ?? ''),
      startsAt: r.startsAt as Date,
      vipUntil: r.vipUntil as Date,
    }));
  }

  /**
   * NT-020 plate interest (Notifications Triggers, GDD 2026-11-26; BF15b):
   * the Captains among `userIds` with any auction bid (a bid or an escrow),
   * any plate Remind me (Drop Day NT-035 / Crown auction NT-036), or a
   * bought or won plate (plate shop, Drop Day edition, Crown auction). The
   * shared default plate 4235 does not count (it is never a registry row;
   * excluded here too). Everyone else is skipped.
   */
  async plateInterest(userIds: readonly string[]): Promise<Set<string>> {
    const ids = userIds
      .filter((u) => Types.ObjectId.isValid(u))
      .map((u) => new Types.ObjectId(u));
    if (!ids.length) return new Set();
    const lists: unknown[][] = await Promise.all([
      this.col('plate_bids').distinct('userId', { userId: { $in: ids } }),
      this.col('plate_escrows').distinct('userId', { userId: { $in: ids } }),
      this.col('plate_reminders').distinct('userId', { userId: { $in: ids } }),
      this.col('plates').distinct('ownerId', {
        ownerId: { $in: ids },
        source: { $in: [...BOUGHT_OR_WON_PLATE_SOURCES] },
        plateNo: { $ne: DEFAULT_PLATE_NO },
      }),
    ]);
    return new Set(lists.flat().map((u) => String(u)));
  }

  /**
   * Each bidder still in an auction and their max (M20: one escrow per
   * Captain; `your_bid` is their own max, shown only to them).
   */
  async openBidders(
    auctionId: string,
  ): Promise<{ userId: string; amount: number }[]> {
    const rows = await this.col('plate_escrows')
      .find(
        { auctionId: new Types.ObjectId(auctionId), status: 'active' },
        { projection: { userId: 1, max: 1 } },
      )
      .toArray();
    return rows.map((r) => ({
      userId: String(r.userId),
      amount: Number(r.max),
    }));
  }

  // ── Segments (Mongo-backed; BigQuery import later) ──
  // `after` pages through members in id order; `{ only }` (BF34b #5) asks
  // whether that one Captain is a member (popup audience).

  /** SG-01: accounts created within the last 3 days. */
  newPlayers(now: Date, after: SegmentCursor, limit: number) {
    return this.userIds(
      { createdAt: { $gte: new Date(now.getTime() - 3 * DAY) } },
      after,
      limit,
    );
  }

  countNewPlayers(now: Date): Promise<number> {
    return this.countUsers({
      createdAt: { $gte: new Date(now.getTime() - 3 * DAY) },
    });
  }

  /** SG-05: last open exactly 7, 14 or 30 days ago (one-day windows). */
  async lapsed(now: Date, after: SegmentCursor, limit: number) {
    const or = [7, 14, 30].map((d) => ({
      lastOpenedAt: {
        $gte: new Date(now.getTime() - (d + 1) * DAY),
        $lt: new Date(now.getTime() - d * DAY),
      },
    }));
    const match: Record<string, unknown> = {};
    if (after) match.userId = idAfter(after);
    const rows = await this.col('gameOpenLog')
      .aggregate<{ _id: Types.ObjectId }>([
        { $match: match },
        { $group: { _id: '$userId', lastOpenedAt: { $max: '$lastOpenedAt' } } },
        { $match: { $or: or } },
        { $sort: { _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map((r) => String(r._id));
  }

  /** SG-03: 5+ ranked (online) matches this ISO week. */
  async weeklyRankedDrifters(
    weekStart: Date,
    after: SegmentCursor,
    limit: number,
  ): Promise<string[]> {
    const match: Record<string, unknown> = {
      roomType: 0,
      settled: true,
      createdAt: { $gte: weekStart },
    };
    if (after) match.userId = idAfter(after);
    const rows = await this.col('match-player-data')
      .aggregate<{ _id: Types.ObjectId }>([
        { $match: match },
        { $group: { _id: '$userId', n: { $sum: 1 } } },
        { $match: { n: { $gte: 5 } } },
        { $sort: { _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map((r) => String(r._id));
  }

  /**
   * SG-06 Vault subscribers / SG-07 Sultan's VIP Circle (§63): Captains whose
   * `sub_status` (M19 `subStatusOf` over the kinds held now: paid or in the
   * store's grace period, not replaced) is in the segment. Mongo prefilter on
   * the kinds held; `inSubStatusSegment` decides (same result, checked).
   */
  async subStatusSegment(
    segmentId: 'SG-06' | 'SG-07',
    now: Date,
    after: SegmentCursor,
    limit: number,
  ): Promise<string[]> {
    const vip = ['vip', 'circle', 'sultans_circle'];
    const match: Record<string, unknown> = {
      replacedByToken: { $exists: false },
      state: { $in: [...ENTITLED_STATES] },
      expiresAt: { $gt: now },
    };
    if (after) match.userId = idAfter(after);
    const held =
      segmentId === 'SG-06'
        ? { kinds: { $in: ['falcon', 'royal'] } }
        : { kinds: { $in: vip } };
    const rows = await this.col('subscriptions')
      .aggregate<{ _id: Types.ObjectId; kinds: string[] }>([
        { $match: match },
        { $group: { _id: '$userId', kinds: { $addToSet: '$kind' } } },
        { $match: held },
        { $sort: { _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows
      .filter((r) =>
        inSubStatusSegment(
          segmentId,
          subStatusOf(
            r.kinds
              .map(normalizeSubscriptionKind)
              .filter((k): k is SubscriptionKind => k !== null),
          ),
        ),
      )
      .map((r) => String(r._id));
  }

  /** Every player account (not staff). */
  allPlayers(after: string | null, limit: number) {
    return this.userIds(
      { role: { $nin: [1, 2, 3, 4, 5, 6, 7] } },
      after,
      limit,
    );
  }

  private async userIds(
    filter: Record<string, unknown>,
    after: SegmentCursor,
    limit: number,
  ): Promise<string[]> {
    const f: Record<string, unknown> = { ...filter };
    if (after) f._id = idAfter(after);
    const rows = await this.col('users')
      .find(f, { projection: { _id: 1 } })
      .sort({ _id: 1 })
      .limit(limit)
      .toArray();
    return rows.map((r) => String(r._id));
  }

  private countUsers(filter: Record<string, unknown>): Promise<number> {
    return this.col('users').countDocuments(filter);
  }
}
