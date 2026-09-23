import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  FindByUserRoomType,
  MatchPlayerData,
  MatchPlayerDataDocument,
  RoomType,
} from '../schemas/match-players-data.schema';
import {
  MatchDataPayloadType,
  MatchScoreboardAggDoc,
  UserMatchHistoryDocs,
} from '../types/match-player-data.types';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class MatchPlayerDataRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  /** Insert a match-player-data document. */
  async create(
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument> {
    const matchPlayer = new this.matchPlayerDataModel(data);
    return await matchPlayer.save();
  }

  /**
   * Atomic join stub for competitive modes (one row per user+match).
   * Uses upsert + $setOnInsert so concurrent joins do not need a prior find.
   * Returns whether this call inserted (`created`) vs matched an existing doc.
   */
  async upsertByUserAndMatch(
    userId: string,
    matchId: string,
    data: Partial<MatchDataPayloadType>,
  ): Promise<{ doc: MatchPlayerDataDocument; created: boolean }> {
    const userOid = new Types.ObjectId(userId);
    const matchOid = new Types.ObjectId(matchId);

    const setOnInsert: Record<string, unknown> = {
      ...data,
      userId: userOid,
      matchId: matchOid,
      settled: data.settled ?? false,
      settledAt: data.settledAt ?? null,
    };

    const result = await this.matchPlayerDataModel.findOneAndUpdate(
      { userId: userOid, matchId: matchOid },
      { $setOnInsert: setOnInsert },
      {
        upsert: true,
        new: true,
        sort: { createdAt: -1 },
        includeResultMetadata: true,
      },
    );

    const doc = result.value;
    if (!doc) {
      throw new InternalServerErrorException(
        'Failed to upsert match player join row',
      );
    }

    // updatedExisting === true → matched existing; false/undefined with upserted → created
    const updatedExisting = Boolean(result.lastErrorObject?.updatedExisting);
    const created = !updatedExisting;

    return { doc, created };
  }

  /** Load one row by id; throws NotFound when absent. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    const query = this.matchPlayerDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Match data do not found!', id);
      throw new NotFoundException('Match data do not found!');
    }

    return findDoc;
  }

  // async findByUserId(
  //   user_id: string,
  //   room_type: RoomType = RoomType.ONLINE_ROOM,
  //   game_mode_id: string,
  //   limit: number = 50,
  //   page: number = 1,
  //   all: boolean = false,
  //   projection?: MongoProjection,
  // ): Promise<{ total: number; data: MongoEntity<MatchPlayerData>[] }> {
  //   if (all) {
  //     const totalMatches = await this.matchPlayerDataModel.countDocuments({});

  //     const query = this.matchPlayerDataModel.find({}).sort({ createdAt: -1 });

  //     if (projection) {
  //       query.select(projection);
  //     }

  //     const findDoc = await query.lean();

  //     return {
  //       total: totalMatches,
  //       data: findDoc,
  //     };
  //   } else {
  //     const skip = (page - 1) * limit;

  //     const results = await this.matchPlayerDataModel.aggregate([
  //       {
  //         $lookup: {
  //           from: 'match-history',
  //           localField: 'matchId',
  //           foreignField: '_id',
  //           as: 'mt',
  //         },
  //       },
  //       {
  //         $unwind: '$mt',
  //       },
  //       {
  //         $match: {
  //           userId: new Types.ObjectId(user_id),
  //           roomType: Number(room_type),
  //           'mt.gameMode': new Types.ObjectId(game_mode_id),
  //         },
  //       },
  //       {
  //         $sort: {
  //           createdAt: -1,
  //         },
  //       },
  //       {
  //         $skip: skip,
  //       },
  //       { $limit: limit },
  //     ]);

  //     // console.log('results: ', results);

  //     return {
  //       total: results.length,
  //       data: results,
  //     };
  //   }
  // }

  /** Recent matches for user filtered by online/custom room and game mode (max 50). */
  async findByUserId(
    user_id: string,
    room_type: FindByUserRoomType = FindByUserRoomType.ONLINE,
    game_mode_id: string,
  ): Promise<UserMatchHistoryDocs[]> {
    return await this.matchPlayerDataModel.aggregate([
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          as: 'mt',
        },
      },
      {
        $unwind: '$mt',
      },
      {
        $match: {
          userId: new Types.ObjectId(user_id),
          ...(room_type === FindByUserRoomType.ONLINE
            ? { roomType: RoomType.ONLINE_ROOM }
            : { roomType: { $ne: RoomType.ONLINE_ROOM } }),
          'mt.gameMode': new Types.ObjectId(game_mode_id),
        },
      },
      { $sort: { createdAt: -1 } },
      { $limit: 50 },
      {
        $lookup: {
          from: 'match-player-data',
          let: { matchId: '$matchId' },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ['$matchId', '$$matchId'] },
              },
            },
            { $count: 'count' },
          ],
          as: 'playersInMatch',
        },
      },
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
          total_players: {
            $ifNull: [{ $arrayElemAt: ['$playersInMatch.count', 0] }, 0],
          },
          createdAt: '$createdAt',
        },
      },
    ]);
  }

  /** All rows for a user sorted by createdAt descending. */
  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      const query = this.matchPlayerDataModel
        .find({ userId })
        .sort({ createdAt: -1 });

      if (projection) {
        query.select(projection);
      }

      const findDoc = await query.lean();

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Aggregate join to match-history to filter rows by game mode id. */
  async findByUserIdAndModeId(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      const result = await this.matchPlayerDataModel.aggregate([
        {
          $match: {
            userId: new Types.ObjectId(userId),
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
        {
          $unwind: '$mt',
        },
        { $match: { 'mt.gameMode': new Types.ObjectId(gameMode) } },
        {
          $sort: { createdAt: -1 },
        },
        {
          $project: !projection
            ? { mt: 0 }
            : {
                mt: 0,
                ...projection,
              },
        },
      ]);

      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Latest user+match row; throws if none (legacy strict lookup). */
  async findByUserIdAndMatchId(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    const findDoc = await this.findLatestByUserAndMatch(
      userId,
      matchId,
      projection,
    );

    if (!findDoc) {
      console.log('Match data do not found!', { userId, matchId });
      throw new NotFoundException('Match data do not found!');
    }

    return findDoc;
  }

  /** Latest row for user+match (any settle state). Null if none. */
  async findLatestByUserAndMatch(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData> | null> {
    const query = this.matchPlayerDataModel
      .findOne({
        userId: new Types.ObjectId(userId),
        matchId: new Types.ObjectId(matchId),
      })
      .sort({ createdAt: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /** Latest unsettled attempt for FreeToPlay multi-round under same matchId. */
  async findLatestUnsettledByUserAndMatch(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData> | null> {
    const query = this.matchPlayerDataModel
      .findOne({
        userId: new Types.ObjectId(userId),
        matchId: new Types.ObjectId(matchId),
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
   * null if already settled by another request.
   */
  async claimSettle(
    id: string,
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument | null> {
    const updated = await this.matchPlayerDataModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(id),
        settled: false,
      },
      {
        $set: {
          ...data,
          settled: true,
          settledAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );

    return updated;
  }

  /** All player rows sharing a match id. */
  async findByMatchId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    const query = this.matchPlayerDataModel.find({
      matchId: new Types.ObjectId(id),
    });

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }

  /** All players in a match with current equipped avatar / name for history scoreboard. */
  async findMatchScoreboardByMatchId(
    matchId: string,
  ): Promise<MatchScoreboardAggDoc[]> {
    return this.matchPlayerDataModel.aggregate([
      { $match: { matchId: new Types.ObjectId(matchId) } },
      { $sort: { position: 1 } },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'player-inventory',
          localField: 'userId',
          foreignField: 'userId',
          as: 'inv',
        },
      },
      {
        $project: {
          _id: 0,
          userId: { $toString: '$userId' },
          playerId: { $ifNull: ['$user.playerId', ''] },
          position: 1,
          dnfReason: 1,
          driftScore: 1,
          topSpeed: 1,
          longestDriftTime: 1,
          first_name: { $ifNull: ['$user.firstName', ''] },
          equipped_avatar: {
            $ifNull: [{ $arrayElemAt: ['$inv.eqpAvatar', 0] }, 0],
          },
          equipped_avatarFrame: {
            $ifNull: [{ $arrayElemAt: ['$inv.eqpAvatarFrame', 0] }, 0],
          },
        },
      },
    ]);
  }

  /** Scan entire collection (seeding/admin). */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    const query = this.matchPlayerDataModel.find({});

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }

  /** Partial update by document id. */
  async update(
    id: string,
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument> {
    const updatedPlayer = await this.matchPlayerDataModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    if (!updatedPlayer) {
      throw new InternalServerErrorException(
        'Error occured while updating Match data ',
      );
    }

    return updatedPlayer;
  }

  /** Remove one match-player row by id. */
  async delete(id: string): Promise<MatchPlayerDataDocument> {
    const deleted = await this.matchPlayerDataModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while updating Match data ',
      );
    }

    return deleted;
  }

  /** Delete every row owned by the user. */
  async deleteByUserId(userId: string) {
    return await this.matchPlayerDataModel.deleteMany({
      userId,
    });
  }

  /** Document count for a user id. */
  async countByUserId(userId: string): Promise<number> {
    return this.matchPlayerDataModel.countDocuments({
      userId: new Types.ObjectId(userId),
    });
  }

  /** Settled rows for stats: position per match in one game mode. */
  async findUserMatchStats(
    userId: string,
    gameMode: string,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    return this.matchPlayerDataModel.aggregate([
      {
        $match: {
          userId: new Types.ObjectId(userId),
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
      {
        $unwind: '$mt',
      },
      { $match: { 'mt.gameMode': new Types.ObjectId(gameMode) } },
      {
        $project: {
          _id: 1,
          matchId: '$mt._id',
          position: 1,
        },
      },
    ]);
  }

  /**
   * Consecutive wins (position === 1) from most recent *already settled* rows
   * in a game mode. The match currently being settled is excluded so this is
   * the prior streak; callers must add 1 when the current result is a win.
   */
  async getWinStreakForGameMode(
    userId: string,
    gameModeId: string,
    excludeMatchId: string,
  ): Promise<number> {
    const rows = await this.matchPlayerDataModel.aggregate<{
      position: number;
    }>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          settled: true,
          matchId: { $ne: new Types.ObjectId(excludeMatchId) },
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
      { $match: { 'mt.gameMode': new Types.ObjectId(gameModeId) } },
      { $sort: { settledAt: -1, createdAt: -1 } },
      { $limit: 20 },
      { $project: { _id: 0, position: 1 } },
    ]);

    let streak = 0;
    for (const row of rows) {
      if (row.position === 1) streak += 1;
      else break;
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
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const rows = await this.matchPlayerDataModel.aggregate<{ _id: unknown }>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          settled: true,
          settledAt: { $gte: startOfDay },
          matchId: { $ne: new Types.ObjectId(excludeMatchId) },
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
      { $match: { 'mt.gameMode': new Types.ObjectId(gameModeId) } },
      { $limit: 1 },
      { $project: { _id: 1 } },
    ]);

    return rows.length === 0;
  }
}
