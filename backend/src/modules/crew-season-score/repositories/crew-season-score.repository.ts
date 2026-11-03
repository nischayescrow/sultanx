import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewSeasonScore,
  CrewSeasonScoreDocument,
} from '../schemas/crew-season-score.schema';
import { CrewScoreResult } from '../crew-score';

/** Leaderboard order: score high to low, then who reached it first. */
const BOARD_SORT = { score: -1, scoredAt: 1, crewId: 1 } as const;

@Injectable()
export class CrewSeasonScoreRepository {
  constructor(
    @InjectModel(CrewSeasonScore.name)
    private readonly scoreModel: Model<CrewSeasonScoreDocument>,
  ) {}

  async ensure(crewId: string, seasonId: number): Promise<void> {
    await this.scoreModel.updateOne(
      {
        crewId: new Types.ObjectId(crewId),
        seasonId,
      },
      {
        $setOnInsert: {
          crewId: new Types.ObjectId(crewId),
          seasonId,
          score: 0,
          qualifiedCount: 0,
          listed: false,
          tiersEarned: 0,
          contributors: [],
        },
      },
      { upsert: true },
    );
  }

  async findRow(
    seasonId: number,
    crewId: string,
  ): Promise<MongoEntity<CrewSeasonScore> | null> {
    return await this.scoreModel
      .findOne({ seasonId, crewId: new Types.ObjectId(crewId) })
      .lean();
  }

  /**
   * Stores the roster standing. `scoredAt` moves only when the score changes;
   * `tiersEarned` only goes up. Returns the stored row.
   */
  async writeStanding(
    crewId: string,
    seasonId: number,
    result: CrewScoreResult,
    tierReached: number,
    now: Date,
  ): Promise<MongoEntity<CrewSeasonScore> | null> {
    const crewObjectId = new Types.ObjectId(crewId);
    const contributors = result.members.map((m) => ({
      userId: new Types.ObjectId(m.userId),
      score: m.rxp,
      matches: m.matches,
      qualified: m.qualified,
    }));
    // Pipeline update so `scoredAt` can compare against the stored score.
    return (await this.scoreModel.collection.findOneAndUpdate(
      { crewId: crewObjectId, seasonId },
      [
        {
          $set: {
            scoredAt: {
              $cond: [
                { $eq: ['$score', result.score] },
                { $ifNull: ['$scoredAt', now] },
                now,
              ],
            },
            tiersEarned: {
              $max: [{ $ifNull: ['$tiersEarned', 0] }, tierReached],
            },
            createdAt: { $ifNull: ['$createdAt', now] },
          },
        },
        {
          $set: {
            score: result.score,
            qualifiedCount: result.qualifiedCount,
            listed: result.listed,
            contributors: { $literal: contributors },
            computedAt: now,
            updatedAt: now,
            finalPlace: { $ifNull: ['$finalPlace', null] },
            finalizedAt: { $ifNull: ['$finalizedAt', null] },
          },
        },
      ],
      { upsert: true, returnDocument: 'after' },
    )) as MongoEntity<CrewSeasonScore> | null;
  }

  async findPage(
    seasonId: number,
    skip: number,
    limit: number,
  ): Promise<MongoEntity<CrewSeasonScore>[]> {
    return await this.scoreModel
      .find({ seasonId, listed: true })
      .sort(BOARD_SORT)
      .skip(skip)
      .limit(limit)
      .lean();
  }

  async countListed(seasonId: number): Promise<number> {
    return await this.scoreModel.countDocuments({ seasonId, listed: true });
  }

  /** Place on the season board. Null when the crew is not listed. */
  async rankOf(
    seasonId: number,
    crewId: string,
  ): Promise<{
    score: number;
    rank: number;
    aboveScore: number | null;
    aboveCrewId: string | null;
  } | null> {
    const mine = await this.findRow(seasonId, crewId);
    if (!mine?.listed) return null;

    const scoredAt = mine.scoredAt ?? new Date(0);
    const aheadFilter = {
      seasonId,
      listed: true,
      $or: [
        { score: { $gt: mine.score } },
        { score: mine.score, scoredAt: { $lt: scoredAt } },
      ],
    };
    const [ahead, above] = await Promise.all([
      this.scoreModel.countDocuments(aheadFilter),
      this.scoreModel
        .findOne(aheadFilter)
        .sort({ score: 1, scoredAt: -1 })
        .select({ score: 1, crewId: 1 })
        .lean(),
    ]);

    return {
      score: mine.score,
      rank: ahead + 1,
      aboveScore: above ? above.score : null,
      aboveCrewId: above ? String(above.crewId) : null,
    };
  }

  /**
   * Crew ids with a row in a season, by `_id` page (season-end run).
   * `withoutListed`: only rows written before M11, which have no `listed`.
   */
  async listSeasonCrewIds(
    seasonId: number,
    afterId: string | undefined,
    limit: number,
    opts: { withoutListed?: boolean } = {},
  ): Promise<{ id: string; crewId: string }[]> {
    const rows = await this.scoreModel
      .find({
        seasonId,
        ...(opts.withoutListed ? { listed: { $exists: false } } : {}),
        ...(afterId ? { _id: { $gt: new Types.ObjectId(afterId) } } : {}),
      })
      .sort({ _id: 1 })
      .limit(limit)
      .select({ crewId: 1 })
      .lean();
    return rows.map((r) => ({ id: String(r._id), crewId: String(r.crewId) }));
  }

  /** Seasons with a row whose season-end run has not finished. */
  async unfinishedSeasonIds(): Promise<number[]> {
    return await this.scoreModel.distinct('seasonId', { finalizedAt: null });
  }

  async setFinalPlace(
    seasonId: number,
    crewId: string,
    place: number,
  ): Promise<void> {
    await this.scoreModel.updateOne(
      { seasonId, crewId: new Types.ObjectId(crewId) },
      { $set: { finalPlace: place } },
    );
  }

  async finishSeason(seasonId: number, at: Date): Promise<void> {
    await this.scoreModel.updateMany(
      { seasonId, finalizedAt: null },
      { $set: { finalizedAt: at } },
    );
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }
}
