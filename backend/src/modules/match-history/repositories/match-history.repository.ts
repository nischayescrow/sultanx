import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from '../schemas/match-history.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MatchHistoryPayload } from '../types/match-history.types';

@Injectable()
export class MatchHistoryRepository {
  constructor(
    @InjectModel(MatchHistory.name)
    private matchHistoryModel: Model<MatchHistoryDocument>,
  ) {}

  /** Persist a new match-history document. */
  async create(
    data: Partial<MatchHistoryPayload>,
  ): Promise<MatchHistoryDocument> {
    const match = new this.matchHistoryModel(data);
    return await match.save();
  }

  /** Lean fetch by Mongo id; null when missing. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory> | null> {
    const query = this.matchHistoryModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Latest CREATED match for the given Unity room id. */
  async findByRoomId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory> | null> {
    const query = this.matchHistoryModel.findOne({
      roomId: id,
      status: MatchStatus.CREATED,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** List all match-history rows (optional field projection). */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory>[]> {
    const query = this.matchHistoryModel.find({});

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Partial update by id; throws when the document does not exist. */
  async update(
    id: string,
    data: Partial<MatchHistoryDocument>,
  ): Promise<MatchHistoryDocument> {
    const updatedMatchHistory = await this.matchHistoryModel.findByIdAndUpdate(
      id,
      data,
      { returnDocument: 'after' },
    );

    if (!updatedMatchHistory) {
      throw new InternalServerErrorException(
        'Error occured while updating match history!',
      );
    }

    // console.log('updatedMatchHistory: ', updatedMatchHistory);

    return updatedMatchHistory;
  }

  /**
   * Atomically replace lobby scoreboard snapshot and bump version.
   * Last successful settle write wins (no freeze).
   */
  async replaceScoreboard(
    id: string,
    scoreboard: Array<{
      player_name: string;
      playerId: string;
      drift_score: number;
      peak_drift_speed: number;
      longest_drift_time: number;
      equipped_avatar: number;
      equipped_avatarFrame: number;
    }>,
  ): Promise<MatchHistoryDocument | null> {
    return this.matchHistoryModel.findByIdAndUpdate(
      id,
      {
        $set: {
          scoreboard,
          scoreboardUpdatedAt: new Date(),
        },
        $inc: { scoreboardVersion: 1 },
      },
      { returnDocument: 'after' },
    );
  }

  /** Hard-delete match history by id. */
  async delete(id: string): Promise<MatchHistoryDocument | null> {
    const deleted = await this.matchHistoryModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting match history!',
      );
    }

    return deleted;
  }
}
