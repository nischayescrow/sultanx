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

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }
}
