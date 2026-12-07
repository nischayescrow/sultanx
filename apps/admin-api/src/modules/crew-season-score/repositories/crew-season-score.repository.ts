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

  async findByCrew(
    crewId: string,
    seasonId: number,
  ): Promise<MongoEntity<CrewSeasonScore> | null> {
    return this.scoreModel
      .findOne({
        crewId: new Types.ObjectId(crewId),
        seasonId,
      })
      .lean();
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreModel.deleteMany({ crewId: new Types.ObjectId(crewId) });
  }
}
