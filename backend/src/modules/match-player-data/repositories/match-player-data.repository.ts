import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  DoNotFinishReason,
  FindByUserRoomType,
  MatchPlayerData,
  MatchPlayerDataDocument,
  RoomType,
} from '../schemas/match-players-data.schema';
import {
  MatchDataPayloadType,
  ProfileMatchRow,
  ProfileRoomFilter,
  UserMatchHistoryDocs,
} from '../types/match-player-data.types';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class MatchPlayerDataRepository {
  private readonly logger = new Logger(MatchPlayerDataRepository.name);

  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  private toObjectIdOrNull(id: string, label: string): Types.ObjectId | null {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Invalid ObjectId (${label}): "${id}"`);
      return null;
    }
    return new Types.ObjectId(id);
  }

  /** Insert a match-player-data document (FreeToPlay multi-attempt joins). */
  async create(
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument> {
    const matchPlayer = new this.matchPlayerDataModel(data);
    return matchPlayer.save();
  }

  /**
   * Atomic join stub for competitive modes (one row per user+match).
   * Uses upsert + $setOnInsert so concurrent joins do not need a prior find.
   */
  async upsertByUserAndMatch(
    userId: string,
    matchId: string,
    data: Partial<MatchDataPayloadType>,
  ): Promise<{ doc: MatchPlayerDataDocument; created: boolean }> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const matchOid = this.toObjectIdOrNull(matchId, 'matchId');
    if (!userOid || !matchOid) {
      throw new NotFoundException('Match data do not found!');
    }

    const setOnInsert: Record<string, unknown> = {
      ...data,
      userId: userOid,
      matchId: matchOid,
      settled: data.settled ?? false,
      settledAt: data.settledAt ?? null,
      multiAttempt: false,
    };

    try {
      const result = await this.matchPlayerDataModel.findOneAndUpdate(
        { userId: userOid, matchId: matchOid, multiAttempt: false },
        { $setOnInsert: setOnInsert },
        {
          upsert: true,
          returnDocument: 'after',
          includeResultMetadata: true,
        },
      );

      const doc = result.value;
      if (!doc) {
        throw new NotFoundException('Failed to upsert match player join row');
      }

      const updatedExisting = Boolean(result.lastErrorObject?.updatedExisting);
      return { doc, created: !updatedExisting };
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        this.logger.warn(
          `Join upsert race userId=${userId} matchId=${matchId}: re-reading`,
        );
        const existing = await this.matchPlayerDataModel.findOne({
          userId: userOid,
          matchId: matchOid,
          multiAttempt: false,
        });
        if (!existing) {
          throw error;
        }
        return { doc: existing, created: false };
      }
      throw error;
    }
  }

  /**
   * Latest 50 settled matches for one user, room bucket, and game mode.
   * Filters the player row first so the match-history join is not a collection scan.
   */
  async findByUserId(
    user_id: string,
    room_type: FindByUserRoomType = FindByUserRoomType.ONLINE,
    game_mode_id: string,
  ): Promise<UserMatchHistoryDocs[]> {
    const userOid = this.toObjectIdOrNull(user_id, 'userId');
    const modeOid = this.toObjectIdOrNull(game_mode_id, 'gameModeId');
    if (!userOid || !modeOid) {
      return [];
    }

    return await this.matchPlayerDataModel.aggregate([
      {
        $match: {
          userId: userOid,
          settled: true,
          ...(room_type === FindByUserRoomType.ONLINE
            ? { roomType: RoomType.ONLINE_ROOM }
            : { roomType: { $ne: RoomType.ONLINE_ROOM } }),
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          pipeline: [
            { $match: { gameMode: modeOid } },
            { $project: { _id: 1 } },
          ],
          as: 'mt',
        },
      },
      { $match: { 'mt.0': { $exists: true } } },
      { $limit: 50 },
      {
        $project: {
          _id: 0,
          id: { $toString: '$_id' },
          match_id: { $toString: '$matchId' },
          position: '$position',
          dnf_reason: { $ifNull: ['$dnfReason', 0] },
          drift_score: '$driftScore',
          xp: '$xp',
          rankXP: { $ifNull: ['$rankXP', 0] },
          longest_drift_time: '$longestDriftTime',
          peak_drift_speed: '$topSpeed',
          createdAt: '$createdAt',
        },
      },
    ]);
  }

  /** Latest row for user+match (any settle state). Null if none or ids invalid. */
  async findLatestByUserAndMatch(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData> | null> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const matchOid = this.toObjectIdOrNull(matchId, 'matchId');
    if (!userOid || !matchOid) {
      return null;
    }

    const query = this.matchPlayerDataModel
      .findOne({ userId: userOid, matchId: matchOid })
      .sort({ createdAt: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /** Latest unsettled row for user+match. Null if none or ids invalid. */
  async findLatestUnsettledByUserAndMatch(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData> | null> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const matchOid = this.toObjectIdOrNull(matchId, 'matchId');
    if (!userOid || !matchOid) {
      return null;
    }

    const query = this.matchPlayerDataModel
      .findOne({
        userId: userOid,
        matchId: matchOid,
        settled: false,
      })
      .sort({ createdAt: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /**
   * Atomic settle claim. Returns updated doc if this request won the race;
   * null if already settled, missing, or id invalid.
   */
  async claimSettle(
    id: string,
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument | null> {
    const oid = this.toObjectIdOrNull(id, 'playerRowId');
    if (!oid) {
      return null;
    }

    return this.matchPlayerDataModel.findOneAndUpdate(
      { _id: oid, settled: false },
      {
        $set: {
          ...data,
          settled: true,
          settledAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );
  }

  /** All player rows sharing a match id. */
  async findByMatchId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    const matchOid = this.toObjectIdOrNull(id, 'matchId');
    if (!matchOid) {
      return [];
    }

    const query = this.matchPlayerDataModel.find({ matchId: matchOid });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /** Partial update by document id; null when missing or id invalid. */
  async update(
    id: string,
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument | null> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Invalid ObjectId on update: "${id}"`);
      return null;
    }

    return this.matchPlayerDataModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  /** BF69: a voided match keeps its row, with nothing earned in it. */
  async markVoided(userId: string, matchId: string): Promise<void> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const matchOid = this.toObjectIdOrNull(matchId, 'matchId');
    if (!userOid || !matchOid) return;
    await this.matchPlayerDataModel.updateMany(
      { userId: userOid, matchId: matchOid },
      {
        $set: {
          voided: true,
          xp: 0,
          coins: 0,
          rankXP: 0,
          driftScore: 0,
          topSpeed: 0,
          longestDriftTime: 0,
          highestSingleDriftScore: 0,
        },
      },
    );
  }

  /** BF73: a late void made this Captain the winner of the Drift Duel. */
  async markCorrectedWin(
    userId: string,
    matchId: string,
    paid: { xp: number; coins: number; rankXP: number },
  ): Promise<void> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const matchOid = this.toObjectIdOrNull(matchId, 'matchId');
    if (!userOid || !matchOid) return;
    await this.matchPlayerDataModel.updateMany(
      { userId: userOid, matchId: matchOid, voided: { $ne: true } },
      { $set: { position: 1, isDraw: false, ...paid } },
    );
  }

  /** Delete every row owned by the user. */
  async deleteByUserId(userId: string) {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    if (!userOid) {
      return { deletedCount: 0 };
    }

    return this.matchPlayerDataModel.deleteMany({ userId: userOid });
  }

  /**
   * Settled rows of one game mode for the profile read model (M09), newest
   * first. `rooms` picks matchmaking or custom rooms (Training never counts);
   * `from`/`to` bound the match start (season window); `limit` caps the rows.
   */
  async findProfileRows(
    userId: string,
    gameModeId: string,
    options: {
      rooms: ProfileRoomFilter;
      from?: Date;
      to?: Date;
      limit?: number;
    },
  ): Promise<ProfileMatchRow[]> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const modeOid = this.toObjectIdOrNull(gameModeId, 'gameModeId');
    if (!userOid || !modeOid) {
      return [];
    }

    const createdAt: Record<string, Date> = {};
    if (options.from) createdAt.$gte = options.from;
    if (options.to) createdAt.$lt = options.to;

    return this.matchPlayerDataModel.aggregate<ProfileMatchRow>([
      {
        $match: {
          userId: userOid,
          settled: true,
          roomType:
            options.rooms === 'matchmaking'
              ? RoomType.ONLINE_ROOM
              : { $in: [RoomType.CREATED_ROOM, RoomType.JOINED_ROOM] },
          ...(Object.keys(createdAt).length ? { createdAt } : {}),
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          pipeline: [
            { $match: { gameMode: modeOid } },
            { $project: { _id: 1 } },
          ],
          as: 'mt',
        },
      },
      { $match: { 'mt.0': { $exists: true } } },
      ...(options.limit ? [{ $limit: options.limit }] : []),
      {
        $project: {
          _id: 0,
          matchId: { $toString: '$matchId' },
          roomType: 1,
          position: 1,
          dnfReason: { $ifNull: ['$dnfReason', 0] },
          isDraw: { $ifNull: ['$isDraw', false] },
          voided: { $ifNull: ['$voided', false] },
          driftScore: { $ifNull: ['$driftScore', 0] },
          longestDriftTime: { $ifNull: ['$longestDriftTime', 0] },
          topSpeed: { $ifNull: ['$topSpeed', 0] },
          rankXP: { $ifNull: ['$rankXP', 0] },
          coins: { $ifNull: ['$coins', 0] },
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ]);
  }

  /**
   * Consecutive finished wins from the newest settled rows in a game mode.
   * A win is position 1 with dnfReason 0. Any other settled match ends the streak.
   * Excludes the match currently being settled.
   */
  async getWinStreakForGameMode(
    userId: string,
    gameModeId: string,
    excludeMatchId: string,
  ): Promise<number> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const modeOid = this.toObjectIdOrNull(gameModeId, 'gameModeId');
    const excludeOid = this.toObjectIdOrNull(excludeMatchId, 'excludeMatchId');
    if (!userOid || !modeOid || !excludeOid) {
      return 0;
    }

    const rows = await this.matchPlayerDataModel.aggregate<{
      position: number;
      dnfReason: number;
    }>([
      {
        $match: {
          userId: userOid,
          settled: true,
          voided: { $ne: true },
          matchId: { $ne: excludeOid },
        },
      },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          as: 'mt',
        },
      },
      { $unwind: '$mt' },
      { $match: { 'mt.gameMode': modeOid } },
      { $sort: { settledAt: -1, createdAt: -1 } },
      { $limit: 20 },
      { $project: { _id: 0, position: 1, dnfReason: 1 } },
    ]);

    let streak = 0;
    for (const row of rows) {
      if (
        row.position === 1 &&
        row.dnfReason === DoNotFinishReason.NONE
      ) {
        streak += 1;
        continue;
      }
      break;
    }
    return streak;
  }

  /**
   * True when the user has no other settled match today for this game mode
   * (excluding the match currently being settled).
   */
  async isFirstMatchOfDayForGameMode(
    userId: string,
    gameModeId: string,
    excludeMatchId: string,
  ): Promise<boolean> {
    const userOid = this.toObjectIdOrNull(userId, 'userId');
    const modeOid = this.toObjectIdOrNull(gameModeId, 'gameModeId');
    const excludeOid = this.toObjectIdOrNull(excludeMatchId, 'excludeMatchId');
    if (!userOid || !modeOid || !excludeOid) {
      return true;
    }

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const rows = await this.matchPlayerDataModel.aggregate<{ _id: unknown }>([
      {
        $match: {
          userId: userOid,
          settled: true,
          settledAt: { $gte: startOfDay },
          matchId: { $ne: excludeOid },
        },
      },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          as: 'mt',
        },
      },
      { $unwind: '$mt' },
      { $match: { 'mt.gameMode': modeOid } },
      { $limit: 1 },
      { $project: { _id: 1 } },
    ]);

    return rows.length === 0;
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.matchPlayerDataModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
