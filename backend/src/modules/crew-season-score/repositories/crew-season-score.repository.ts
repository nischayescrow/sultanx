import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewSeasonScore,
  CrewSeasonScoreDocument,
} from '../schemas/crew-season-score.schema';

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
          contributors: [],
        },
      },
      { upsert: true },
    );
  }

  async findPage(
    seasonId: number,
    skip: number,
    limit: number,
  ): Promise<MongoEntity<CrewSeasonScore>[]> {
    return await this.scoreModel
      .find({ seasonId })
      .sort({ score: -1, createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean();
  }

  async rankOf(
    seasonId: number,
    crewId: string,
  ): Promise<{
    score: number;
    rank: number;
    aboveScore: number | null;
    aboveCrewId: string | null;
  } | null> {
    const mine = await this.scoreModel
      .findOne({ seasonId, crewId: new Types.ObjectId(crewId) })
      .lean();

    if (!mine) return null;

    const ahead = await this.scoreModel.countDocuments({
      seasonId,
      $or: [
        { score: { $gt: mine.score } },
        { score: mine.score, createdAt: { $lt: mine.createdAt } },
      ],
    });

    const above = await this.scoreModel
      .findOne({
        seasonId,
        $or: [
          { score: { $gt: mine.score } },
          {
            score: mine.score,
            createdAt: { $lt: mine.createdAt ?? new Date(0) },
          },
        ],
      })
      .sort({ score: 1, createdAt: -1 })
      .select({ score: 1, crewId: 1 })
      .lean();

    return {
      score: mine.score,
      rank: ahead + 1,
      aboveScore: above ? above.score : null,
      aboveCrewId: above ? String(above.crewId) : null,
    };
  }

  async topContributors(
    seasonId: number,
    crewId: string,
    limit: number,
  ): Promise<{ userId: Types.ObjectId; score: number }[]> {
    const doc = await this.scoreModel
      .findOne({ seasonId, crewId: new Types.ObjectId(crewId) })
      .select({ contributors: 1 })
      .lean();

    if (!doc) return [];

    return [...doc.contributors]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /**
   * Apply a RankXP delta to one member and recompute the crew total.
   * Losses stop at 0. Joining or leaving does not call this.
   */
  async addContributorRankXp(
    crewId: string,
    seasonId: number,
    userId: string,
    delta: number,
    cap: number,
  ): Promise<void> {
    if (!Number.isFinite(delta) || delta === 0) return;
    if (!Types.ObjectId.isValid(crewId) || !Types.ObjectId.isValid(userId)) {
      return;
    }

    const crewObjectId = new Types.ObjectId(crewId);
    const userObjectId = new Types.ObjectId(userId);
    await this.ensure(crewId, seasonId);

    const grant = grantExpression(delta, cap);

    const nextContributors = {
      $cond: [
        {
          $in: [userObjectId, { $ifNull: ['$contributors.userId', []] }],
        },
        {
          $map: {
            input: '$contributors',
            as: 'c',
            in: {
              $cond: [
                { $eq: ['$$c.userId', userObjectId] },
                {
                  userId: '$$c.userId',
                  score: { $max: [0, { $add: ['$$c.score', grant] }] },
                },
                '$$c',
              ],
            },
          },
        },
        delta < 0
          ? { $ifNull: ['$contributors', []] }
          : {
              $concatArrays: [
                { $ifNull: ['$contributors', []] },
                [
                  {
                    userId: userObjectId,
                    score: cap > 0 ? { $min: [cap, delta] } : delta,
                  },
                ],
              ],
            },
      ],
    };

    // One stage so the crew total is the sum of the rows just written.
    await this.scoreModel.collection.updateOne(
      { crewId: crewObjectId, seasonId },
      [
        {
          $replaceWith: {
            $let: {
              vars: { nextContributors },
              in: {
                $mergeObjects: [
                  '$$ROOT',
                  {
                    contributors: '$$nextContributors',
                    score: {
                      $max: [
                        0,
                        {
                          $sum: {
                            $map: {
                              input: '$$nextContributors',
                              as: 'row',
                              in: '$$row.score',
                            },
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      ],
    );
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }
}

/** Mongo expression for `crewRankXpGrant($$c.score, delta, cap)`. */
function grantExpression(
  delta: number,
  cap: number,
): number | Record<string, unknown> {
  if (delta < 0) {
    return {
      $max: [delta, { $subtract: [0, { $max: [0, '$$c.score'] }] }],
    };
  }
  if (cap <= 0) return delta;
  return {
    $max: [0, { $min: [delta, { $subtract: [cap, '$$c.score'] }] }],
  };
}
