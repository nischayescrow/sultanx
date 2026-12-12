import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  PlayerRankState,
  PlayerRankStateDocument,
  RankSubTier,
} from '../schemas/player-rank-state.schema';
import { PlayerRankStatePatch } from '../types/player-rank-state.type';

/**
 * Match ids kept on a rank row (newest last). A settle retry comes within
 * about 4 h of the first attempt (MAX_SETTLE_ATTEMPTS), far fewer matches.
 */
export const RANKED_MATCH_IDS_KEPT = 50;

@Injectable()
export class PlayerRankStateRepository {
  constructor(
    @InjectModel(PlayerRankState.name)
    private readonly stateModel: Model<PlayerRankStateDocument>,
  ) {}

  /** Creates a seasonal ladder row for one user and season. */
  async create(data: {
    userId: string | Types.ObjectId;
    seasonId: number;
    rank?: PlayerRankNo;
    subTier?: RankSubTier;
    rankXp?: number;
    demotionShieldActive?: boolean;
    duelWinStreak?: number;
    lastRankedMatchAt?: Date | null;
    lastDecayAt?: Date | null;
    placementRemaining?: number;
    peakRankThisSeason?: PlayerRankNo;
    seasonEndReveal?: PlayerRankStatePatch['seasonEndReveal'];
  }): Promise<PlayerRankStateDocument> {
    const doc = new this.stateModel({
      ...data,
      userId: new Types.ObjectId(String(data.userId)),
    });
    return doc.save();
  }

  /** Loads rank state for a user in a given season, or null if none. */
  async findByUserAndSeason(
    userId: string,
    seasonId: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRankState> | null> {
    const query = this.stateModel.findOne({
      userId: new Types.ObjectId(userId),
      seasonId,
    });
    if (projection) {
      query.select(projection);
    }
    return query.lean();
  }

  /** Same as findByUserAndSeason but throws NotFoundException when absent. */
  async requireByUserAndSeason(
    userId: string,
    seasonId: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRankState>> {
    const doc = await this.findByUserAndSeason(userId, seasonId, projection);
    if (!doc) {
      throw new NotFoundException(
        `Player rank state not found for user ${userId} season ${seasonId}`,
      );
    }
    return doc;
  }

  /** All seasonal rows for a user, newest seasonId first. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRankState>[]> {
    const query = this.stateModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ seasonId: -1 });
    if (projection) {
      query.select(projection);
    }
    return query.lean();
  }

  /** The user's latest row of a season before `seasonId` (soft reset source). */
  async findLatestBefore(
    userId: string,
    seasonId: number,
  ): Promise<MongoEntity<PlayerRankState> | null> {
    return this.stateModel
      .findOne({
        userId: new Types.ObjectId(userId),
        seasonId: { $lt: seasonId },
      })
      .sort({ seasonId: -1 })
      .lean();
  }

  /** One `_id` page of a season's user ids (season-end soft reset batch). */
  async listSeasonUserIds(opts: {
    seasonId: number;
    afterId?: string;
    limit: number;
  }): Promise<{ _id: Types.ObjectId; userId: Types.ObjectId }[]> {
    const filter: Record<string, unknown> = { seasonId: opts.seasonId };
    if (opts.afterId) {
      filter._id = { $gt: new Types.ObjectId(opts.afterId) };
    }
    return this.stateModel
      .find(filter, { userId: 1 })
      .sort({ _id: 1 })
      .limit(opts.limit)
      .lean<{ _id: Types.ObjectId; userId: Types.ObjectId }[]>();
  }

  /** Counts a season's rows (season-end run report). */
  async countSeason(seasonId: number): Promise<number> {
    return this.stateModel.countDocuments({ seasonId });
  }

  /** Patches ladder fields on the unique (userId, seasonId) document. */
  async updateByUserAndSeason(
    userId: string,
    seasonId: number,
    patch: PlayerRankStatePatch,
  ): Promise<MongoEntity<PlayerRankState>> {
    const updated = await this.stateModel
      .findOneAndUpdate(
        {
          userId: new Types.ObjectId(userId),
          seasonId,
        },
        { $set: patch },
        { returnDocument: 'after' },
      )
      .lean();

    if (!updated) {
      throw new NotFoundException(
        `Player rank state not found for user ${userId} season ${seasonId}`,
      );
    }
    return updated;
  }

  /**
   * As updateByUserAndSeason, once per match: the patch and `matchId` go in
   * one write that skips a row already holding `matchId`. `applied` is false
   * when an earlier attempt already wrote this match (the row is returned
   * unchanged).
   */
  async updateByUserAndSeasonOnce(
    userId: string,
    seasonId: number,
    patch: PlayerRankStatePatch,
    matchId: string,
  ): Promise<{ doc: MongoEntity<PlayerRankState>; applied: boolean }> {
    const key = { userId: new Types.ObjectId(userId), seasonId };
    const updated = await this.stateModel
      .findOneAndUpdate(
        { ...key, rankedMatchIds: { $ne: matchId } },
        {
          $set: patch,
          $push: {
            rankedMatchIds: {
              $each: [matchId],
              $slice: -RANKED_MATCH_IDS_KEPT,
            },
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
    if (updated) return { doc: updated, applied: true };
    const doc = await this.stateModel.findOne(key).lean();
    if (!doc) {
      throw new NotFoundException(
        `Player rank state not found for user ${userId} season ${seasonId}`,
      );
    }
    return { doc, applied: false };
  }

  /** Removes every seasonal rank-state row for account deletion. */
  async deleteByUserId(userId: string) {
    return this.stateModel.deleteMany({
      userId: new Types.ObjectId(userId),
    });
  }

  /**
   * Rows of a season whose highest rank reached is `peakAtLeast` or higher
   * (lower PlayerRankNo = higher prestige), in `_id` order for paging.
   */
  async findSeasonPeaks(opts: {
    seasonId: number;
    peakAtLeast: PlayerRankNo;
    afterId?: string;
    limit: number;
  }): Promise<
    {
      _id: Types.ObjectId;
      userId: Types.ObjectId;
      peakRankThisSeason: PlayerRankNo;
    }[]
  > {
    const filter: Record<string, unknown> = {
      seasonId: opts.seasonId,
      peakRankThisSeason: { $lte: opts.peakAtLeast },
    };
    if (opts.afterId) {
      filter._id = { $gt: new Types.ObjectId(opts.afterId) };
    }
    return this.stateModel
      .find(filter, { userId: 1, peakRankThisSeason: 1 })
      .sort({ _id: 1 })
      .limit(opts.limit)
      .lean<
        {
          _id: Types.ObjectId;
          userId: Types.ObjectId;
          peakRankThisSeason: PlayerRankNo;
        }[]
      >();
  }
}
