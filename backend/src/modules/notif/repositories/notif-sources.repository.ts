import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';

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
 * `plate_bids`, `users`.
 */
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
  ): Promise<
    { id: string; plateAssetId: number; endsAt: Date; topBid: number }[]
  > {
    const rows = await this.col('plate_auctions')
      .find(
        { status: 'live', endsAt: { $gt: from, $lte: to } },
        { projection: { plateAssetId: 1, endsAt: 1, currentHighestBid: 1 } },
      )
      .toArray();
    return rows.map((r) => ({
      id: String(r._id),
      plateAssetId: Number(r.plateAssetId),
      endsAt: r.endsAt as Date,
      topBid: Number(r.currentHighestBid ?? 0),
    }));
  }

  /** Each bidder's best still-open bid on an auction. */
  async openBidders(
    auctionId: string,
  ): Promise<{ userId: string; amount: number }[]> {
    const rows = await this.col('plate_bids')
      .aggregate<{ _id: Types.ObjectId; amount: number }>([
        {
          $match: {
            auctionId: new Types.ObjectId(auctionId),
            status: { $in: ['active', 'outbid'] },
          },
        },
        { $group: { _id: '$userId', amount: { $max: '$amount' } } },
      ])
      .toArray();
    return rows.map((r) => ({ userId: String(r._id), amount: r.amount }));
  }

  /** Plate label for copy: catalog display number, else its English name. */
  async plateLabel(plateAssetId: number): Promise<string> {
    const doc = await this.col('assetData').findOne(
      { assetType: 'number_plate_number', assetId: plateAssetId },
      { projection: { assetName: 1, metaData: 1 } },
    );
    const meta = doc?.metaData as { displayNumber?: string } | undefined;
    const name = doc?.assetName as { en?: string } | undefined;
    return meta?.displayNumber ?? name?.en ?? `#${plateAssetId}`;
  }

  // ── Segments (Mongo-backed; BigQuery import later) ──

  /** SG-01: accounts created within the last 3 days. */
  newPlayers(now: Date, after: string | null, limit: number) {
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
  async lapsed(now: Date, after: string | null, limit: number) {
    const or = [7, 14, 30].map((d) => ({
      lastOpenedAt: {
        $gte: new Date(now.getTime() - (d + 1) * DAY),
        $lt: new Date(now.getTime() - d * DAY),
      },
    }));
    const match: Record<string, unknown> = {};
    if (after) match.userId = { $gt: new Types.ObjectId(after) };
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
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const match: Record<string, unknown> = {
      roomType: 0,
      settled: true,
      createdAt: { $gte: weekStart },
    };
    if (after) match.userId = { $gt: new Types.ObjectId(after) };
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
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const f: Record<string, unknown> = { ...filter };
    if (after) f._id = { $gt: new Types.ObjectId(after) };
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
