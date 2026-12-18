import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  MatchHistory,
  MatchHistoryDocument,
  MatchStatus,
} from '../schemas/match-history.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MatchHistoryPayload } from '../types/match-history.types';

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class MatchHistoryRepository {
  private readonly logger = new Logger(MatchHistoryRepository.name);

  constructor(
    @InjectModel(MatchHistory.name)
    private matchHistoryModel: Model<MatchHistoryDocument>,
  ) {}

  /**
   * Persist a new match-history document.
   * Returns null on E11000 (another CREATED row already exists for roomId).
   */
  async create(
    data: Partial<MatchHistoryPayload>,
  ): Promise<MatchHistoryDocument | null> {
    const match = new this.matchHistoryModel(data);
    try {
      return await match.save();
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        this.logger.warn(
          `Match history create race roomId=${data.roomId}: duplicate CREATED`,
        );
        return null;
      }
      throw error;
    }
  }

  /** Lean fetch by Mongo id; null when missing or id invalid. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchHistory> | null> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Match history id is invalid: "${id}"`);
      return null;
    }

    const query = this.matchHistoryModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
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

    return query.lean();
  }

  /** Partial update by id; null when missing or id invalid. */
  async update(
    id: string,
    data: Partial<MatchHistoryDocument>,
  ): Promise<MatchHistoryDocument | null> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Match history id is invalid on update: "${id}"`);
      return null;
    }

    return this.matchHistoryModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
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
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(
        `Match history id is invalid on replaceScoreboard: "${id}"`,
      );
      return null;
    }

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

  /**
   * Server settlement (G01, P1 T31): the history row of a server-owned
   * match, keyed by the match id. Idempotent (insert once, then no-op).
   */
  async upsertServerMatch(
    id: string,
    data: Partial<MatchHistoryPayload>,
  ): Promise<void> {
    await this.matchHistoryModel.updateOne(
      { _id: new Types.ObjectId(id) },
      { $setOnInsert: { ...data, _id: new Types.ObjectId(id) } },
      { upsert: true },
    );
  }

  /**
   * BF73 (Rank Algorithm #29): the voided opponent of a Drift Duel scores 0 on
   * the scoreboard. Everyone but the winner, so a since deleted opponent (no
   * id on the row) is found too.
   */
  async zeroOpponent(
    id: string,
    winnerPlayerId: string,
  ): Promise<{ roomId: string } | null> {
    return this.matchHistoryModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), 'scoreboard.playerId': winnerPlayerId },
        {
          $set: {
            'scoreboard.$[o].drift_score': 0,
            'scoreboard.$[o].peak_drift_speed': 0,
            'scoreboard.$[o].longest_drift_time': 0,
          },
        },
        { arrayFilters: [{ 'o.playerId': { $ne: winnerPlayerId } }] },
      )
      .select({ roomId: 1 })
      .lean<{ roomId: string }>();
  }

  /** Hard-delete match history by id; null when missing or id invalid. */
  async delete(id: string): Promise<MatchHistoryDocument | null> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Match history id is invalid on delete: "${id}"`);
      return null;
    }

    return this.matchHistoryModel.findByIdAndDelete(id);
  }

  /** Matches whose scoreboard holds one of `ids` (user id or public Player ID). */
  async findCaptainMatches(
    ids: string[],
  ): Promise<{ id: string; roomId: string }[]> {
    const rows = await this.matchHistoryModel
      .find({ 'scoreboard.playerId': { $in: ids } }, { _id: 1, roomId: 1 })
      .lean<{ _id: Types.ObjectId; roomId: string }[]>();
    return rows.map((m) => ({ id: String(m._id), roomId: m.roomId }));
  }

  /**
   * Legal Rule 3: strips the Captain's name, id and profile look from Match
   * History scoreboards (a scoreboard stores either the user id or the public
   * Player ID) and flags the row.
   */
  async anonymiseCaptain(ids: string[], name: string): Promise<void> {
    await this.matchHistoryModel.updateMany(
      { 'scoreboard.playerId': { $in: ids } },
      {
        $set: {
          'scoreboard.$[p].player_name': name,
          'scoreboard.$[p].playerId': '',
          'scoreboard.$[p].equipped_avatar': 0,
          'scoreboard.$[p].equipped_avatarFrame': 0,
          'scoreboard.$[p].deleted': true,
        },
      },
      { arrayFilters: [{ 'p.playerId': { $in: ids } }] },
    );
  }
}
