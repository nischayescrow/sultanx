import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isMongoId } from 'class-validator';
import {
  assignSequenceRanks,
  LEADERBOARD_PREV_POSITION_FIELD,
  Leaderboard,
  LeaderboardDocument,
  LeaderboardPeriod,
  LeaderboardScope,
  LeaderboardSortField,
} from '../schemas/leaderboard.schema';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from '../dto/create-leaderboard.dto';
import { LeaderBaordResDoc } from '../types/leaderboard.type';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';

const UNSET_PREVIOUS_POSITIONS = {
  prevGlobalDailyPosition: 0,
  prevFriendsDailyPosition: 0,
  prevGlobalWeeklyPosition: 0,
  prevFriendsWeeklyPosition: 0,
  prevGlobalSeasonPosition: 0,
  prevFriendsSeasonPosition: 0,
};

function previousPositionField(
  sortField: LeaderboardSortField,
  scope: LeaderboardScope,
): string {
  const period =
    sortField === 'dailyRankXp'
      ? LeaderboardPeriod.TODAY
      : sortField === 'weeklyRankXp'
        ? LeaderboardPeriod.WEEKLY
        : LeaderboardPeriod.SEASON;
  return LEADERBOARD_PREV_POSITION_FIELD[period][scope];
}

@Injectable()
export class LeaderboardRepository {
  constructor(
    @InjectModel(Leaderboard.name)
    private leaderboardModel: Model<LeaderboardDocument>,
  ) {}

  /** Insert one leaderboard row for a user and ranked game mode. */
  async create(data: CreateLeaderboardDto): Promise<LeaderboardDocument> {
    const leaderboard = new this.leaderboardModel({
      userId: data.userId,
      gameMode: data.gameMode,
      dailyRankXp: data.dailyRankXp ?? 0,
      weeklyRankXp: data.weeklyRankXp ?? 0,
      seasonRankXp: data.seasonRankXp ?? 0,
      eligible: true,
      ...UNSET_PREVIOUS_POSITIONS,
    });

    return await leaderboard.save();
  }

  /** Bulk insert board rows (signup creates DriftDual + Eliminate). */
  async createMany(data: CreateLeaderboardDto[]): Promise<void> {
    if (data.length === 0) {
      return;
    }

    await this.leaderboardModel.insertMany(
      data.map((dto) => ({
        userId: dto.userId,
        gameMode: dto.gameMode,
        dailyRankXp: dto.dailyRankXp ?? 0,
        weeklyRankXp: dto.weeklyRankXp ?? 0,
        seasonRankXp: dto.seasonRankXp ?? 0,
        eligible: true,
        ...UNSET_PREVIOUS_POSITIONS,
      })),
      { ordered: false },
    );
  }

  /** Lookup board document for user + game mode ObjectId. */
  async findByUserIdAndMode(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard> | null> {
    const query = this.leaderboardModel.findOne({
      userId: this.toObjectIdOrThrow(userId, 'userId'),
      gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** All leaderboard docs owned by a user. */
  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>[]> {
    const query = this.leaderboardModel.find({
      userId: this.toObjectIdOrThrow(userId, 'userId'),
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Board row by Mongo id; throws when missing. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Leaderboard>> {
    const query = this.leaderboardModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Leaderboard do not found!', id);
      throw new NotFoundException('Leaderboard do not found!');
    }

    return findDoc;
  }

  /** Partial update on a leaderboard document. */
  async update(
    id: string,
    data: UpdateLeaderboardDto,
  ): Promise<LeaderboardDocument | null> {
    data = removeUndefined<UpdateLeaderboardDto>(data);

    return await this.leaderboardModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  /** Atomically apply RankXP delta to all three period counters (upsert if missing). */
  async incRankXpDelta(
    userId: string,
    gameMode: string,
    rankXpDelta: number,
  ): Promise<void> {
    await this.leaderboardModel.updateOne(
      {
        userId: this.toObjectIdOrThrow(userId, 'userId'),
        gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
      },
      {
        $inc: {
          dailyRankXp: rankXpDelta,
          weeklyRankXp: rankXpDelta,
          seasonRankXp: rankXpDelta,
        },
        $setOnInsert: {
          eligible: true,
          ...UNSET_PREVIOUS_POSITIONS,
        },
      },
      { upsert: true },
    );
  }

  /**
   * BF69: takes a voided match's Rank XP off the counters that still hold it,
   * once per match. A gain never takes a counter below 0; a loss is added back.
   */
  async takeBackRankXp(
    userId: string,
    gameMode: string,
    match: { matchId: string; rankXp: number; fields: LeaderboardSortField[] },
  ): Promise<void> {
    const { matchId, rankXp, fields } = match;
    const next = (field: LeaderboardSortField) => {
      const current = { $ifNull: [`$${field}`, 0] };
      const left = { $subtract: [current, rankXp] };
      return rankXp > 0
        ? { $cond: [{ $gt: [current, 0] }, { $max: [0, left] }, current] }
        : left;
    };
    await this.leaderboardModel.updateOne(
      {
        userId: this.toObjectIdOrThrow(userId, 'userId'),
        gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
        voidedMatchIds: { $ne: matchId },
      },
      [
        {
          $set: {
            ...Object.fromEntries(fields.map((f) => [f, next(f)])),
            voidedMatchIds: {
              $concatArrays: [{ $ifNull: ['$voidedMatchIds', []] }, [matchId]],
            },
          },
        },
      ],
      { updatePipeline: true },
    );
  }

  /** Delete one board row by id. */
  async delete(id: string): Promise<LeaderboardDocument | null> {
    return await this.leaderboardModel.findByIdAndDelete(id);
  }

  /** Remove every board document for a user. */
  async deleteByUserId(userId: string) {
    return await this.leaderboardModel.deleteMany({
      userId: this.toObjectIdOrThrow(userId, 'userId'),
    });
  }

  /** Truncate entire leaderboard collection (seeding). */
  async deleteAll(): Promise<void> {
    await this.leaderboardModel.deleteMany({});
  }

  /**
   * Top rows for one mode. Sort and limit use the eligible score index,
   * then user and inventory are loaded only for that page.
   * Equal Rank XP still gets the next position, ordered by board _id.
   */
  async getLeaderboardWithUsers(
    mode: string,
    sortField: LeaderboardSortField,
    limit: number = 100,
    page: number = 1,
    userIds?: string[],
  ): Promise<{
    data: Partial<LeaderBaordResDoc>[];
    total: number;
  }> {
    const skip = Math.max(page - 1, 0) * limit;
    const findQuery: Record<string, unknown> = {
      gameMode: this.toObjectIdOrThrow(mode, 'gameMode'),
      eligible: true,
    };

    if (userIds && userIds.length > 0) {
      findQuery.userId = {
        $in: userIds
          .filter((id) => isMongoId(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }

    const rows = await this.leaderboardModel.aggregate<
      Partial<LeaderBaordResDoc>
    >([
      { $match: findQuery },
      { $sort: { [sortField]: -1, _id: 1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'user',
        },
      },
      // Legal Rule 3: a deleted Captain's row stays on the board, unnamed.
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'player-inventory',
          localField: 'userId',
          foreignField: 'userId',
          as: 'inventory',
        },
      },
      {
        $unwind: {
          path: '$inventory',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $project: {
          _id: 0,
          id: { $toString: '$_id' },
          rating: `$${sortField}`,
          user_id: '$user.playerId',
          first_name: '$user.firstName',
          last_name: '$user.lastName',
          picture: '$user.picture',
          avatar_id: { $ifNull: ['$inventory.eqpAvatar', 0] },
          equipped_avatarFrame: {
            $ifNull: ['$inventory.eqpAvatarFrame', 0],
          },
          equipped_nameFrame: {
            $ifNull: ['$inventory.eqpNameFrame', 0],
          },
          status: { $ifNull: ['$user.liveStatus', 0] },
          deleted: { $eq: [{ $type: '$user' }, 'missing'] },
        },
      },
    ]);

    const data = assignSequenceRanks(
      rows.map((row) => ({ ...row, rating: Number(row.rating ?? 0) })),
      skip + 1,
    );

    return { data, total: data.length };
  }

  /** Cron: zero daily Rank XP and both daily previous positions. */
  async resetDailyBoards(): Promise<void> {
    await this.leaderboardModel.updateMany(
      {},
      {
        $set: {
          dailyRankXp: 0,
          prevGlobalDailyPosition: 0,
          prevFriendsDailyPosition: 0,
        },
      },
    );
  }

  /** Cron: zero weekly Rank XP and both weekly previous positions. */
  async resetWeeklyBoards(): Promise<void> {
    await this.leaderboardModel.updateMany(
      {},
      {
        $set: {
          weeklyRankXp: 0,
          prevGlobalWeeklyPosition: 0,
          prevFriendsWeeklyPosition: 0,
        },
      },
    );
  }

  /** Zero season Rank XP and both season previous positions. */
  async resetSeasonBoards(): Promise<void> {
    await this.leaderboardModel.updateMany(
      {},
      {
        $set: {
          seasonRankXp: 0,
          prevGlobalSeasonPosition: 0,
          prevFriendsSeasonPosition: 0,
        },
      },
    );
  }

  /** Hide or show every board row for a user (blocked account or admin). */
  async setEligibleByUserId(userId: string, eligible: boolean): Promise<void> {
    await this.leaderboardModel.updateMany(
      { userId: this.toObjectIdOrThrow(userId, 'userId') },
      { $set: { eligible } },
    );
  }

  /**
   * Store the first rank of this period+scope. Later reads keep that baseline
   * until the period reset clears it.
   */
  async setPreviousPositionIfUnset(
    userId: string,
    gameMode: string,
    sortField: LeaderboardSortField,
    scope: LeaderboardScope,
    position: number,
  ): Promise<void> {
    if (position < 1) return;

    const field = previousPositionField(sortField, scope);
    await this.leaderboardModel.updateOne(
      {
        userId: this.toObjectIdOrThrow(userId, 'userId'),
        gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
        $or: [
          { [field]: 0 },
          { [field]: { $exists: false } },
          { [field]: null },
        ],
      },
      { $set: { [field]: position } },
    );
  }

  /**
   * Sequence rank in sort order: higher score first, then lower board _id.
   * Equal scores get consecutive positions. previousPosition 0 means no baseline yet.
   */
  async getUserRank(
    userId: string,
    gameMode: string,
    sortField: LeaderboardSortField,
    scopedUserIds?: string[],
    scope: LeaderboardScope = 'global',
  ) {
    const prevField = previousPositionField(sortField, scope);
    const userDoc = await this.leaderboardModel
      .findOne({
        gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
        userId: this.toObjectIdOrThrow(userId, 'userId'),
        eligible: true,
      })
      .select({
        userId: 1,
        dailyRankXp: 1,
        weeklyRankXp: 1,
        seasonRankXp: 1,
        [prevField]: 1,
      })
      .lean();

    if (!userDoc) {
      console.log('Leaderboard do not found!', { userId, gameMode });
      throw new NotFoundException('Leaderboard do not found!');
    }

    const userScore = Number(userDoc[sortField] ?? 0);
    const aheadMatch: Record<string, unknown> = {
      gameMode: this.toObjectIdOrThrow(gameMode, 'gameMode'),
      eligible: true,
      $or: [
        { [sortField]: { $gt: userScore } },
        { [sortField]: userScore, _id: { $lt: userDoc._id } },
      ],
    };

    if (scopedUserIds && scopedUserIds.length > 0) {
      aheadMatch.userId = {
        $in: scopedUserIds
          .filter((id) => isMongoId(id))
          .map((id) => new Types.ObjectId(id)),
      };
    }

    const ahead = await this.leaderboardModel.countDocuments(aheadMatch);
    const storedPrevious = Number(
      (userDoc as unknown as Record<string, unknown>)[prevField] ?? 0,
    );

    return {
      rank: ahead + 1,
      userId: userDoc.userId,
      rating: userScore,
      previousPosition: storedPrevious > 0 ? storedPrevious : 0,
    };
  }

  /** Seeding helper: set all three period scores on a user/mode board. */
  async applySimulatedRankXp(params: {
    userId: string;
    gameMode: string;
    dailyRankXp: number;
    weeklyRankXp: number;
    seasonRankXp: number;
  }): Promise<void> {
    await this.leaderboardModel.updateOne(
      {
        userId: this.toObjectIdOrThrow(params.userId, 'userId'),
        gameMode: this.toObjectIdOrThrow(params.gameMode, 'gameMode'),
      },
      {
        $set: {
          dailyRankXp: params.dailyRankXp,
          weeklyRankXp: params.weeklyRankXp,
          seasonRankXp: params.seasonRankXp,
        },
        $setOnInsert: {
          eligible: true,
          ...UNSET_PREVIOUS_POSITIONS,
        },
      },
      { upsert: true },
    );
  }

  /** Validate Mongo id strings before aggregation $match stages. */
  private toObjectIdOrThrow(id: string, field: string): Types.ObjectId {
    if (!id || !isMongoId(id)) {
      throw new BadRequestException(
        `Invalid ${field}: must be a Mongo ObjectId`,
      );
    }
    return new Types.ObjectId(id);
  }
}
