import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, isValidObjectId, Model, Types } from 'mongoose';
import {
  User,
  UserAccStatus,
  UserDocument,
  UserLiveStatus,
  UserRole,
  STAFF_ROLES,
} from '../schemas/user.schema';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';
import { CreateUserDto, UpdateUserDto } from '../dto/create-user.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  cumulativeLxp,
  LEVEL_CAP,
  MAX_TOTAL_LXP,
} from '@/modules/playerlevel/level-curve';

/** Players omit `role`; staff have a role. `$nin` matches a missing field. */
const NOT_ADMIN_FILTER = { role: { $nin: [...STAFF_ROLES] } };

/** Replays only hit recent matches; older matchIds are already settled. */
const RECENT_COMPLETED_MATCH_IDS_CAP = 50;

/** The `firstName_unique_ci` index collation (user.schema.ts). */
const USERNAME_COLLATION = { locale: 'en', strength: 2 } as const;

@Injectable()
export class UserRepository {
  constructor(
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
  ) {}

  /** Persists a new user document (caller supplies playerId when required). */
  async create(data: CreateUserDto): Promise<UserDocument> {
    const user = new this.userModel(data);
    return await user.save();
  }

  /**
   * True when any user already uses this firstName, ignoring case (Garage
   * #10; the same collation as the `firstName_unique_ci` index, so a
   * generated name never meets the index as a clash).
   */
  async existsByFirstName(firstName: string): Promise<boolean> {
    const doc = await this.userModel
      .exists({ firstName })
      .collation(USERNAME_COLLATION);
    return doc !== null;
  }

  /**
   * Id of the player whose Username is `name`, ignoring case, any status
   * (Usernames are unique; friend search matches them ignoring case).
   */
  async findIdByUsername(name: string): Promise<string | null> {
    const exact = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!exact) return null;
    const doc = await this.userModel.exists({
      firstName: { $regex: `^${exact}$`, $options: 'i' },
    });
    return doc ? String(doc._id) : null;
  }

  /** Returns Mongo _id when the public playerId is taken, else null. */
  async existsByPlayerId(playerId: string): Promise<{
    _id: Types.ObjectId;
  } | null> {
    const doc = await this.userModel.exists({ playerId });
    return doc !== null ? doc : null;
  }

  /** Finds user by _id; `all` skips active-only filter but still hides admins. */
  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    const findQuery = all
      ? {
          $and: [{ _id: id }, NOT_ADMIN_FILTER],
        }
      : {
          $and: [
            { _id: id },
            { accStatus: UserAccStatus.ACTIVE },
            NOT_ADMIN_FILTER,
          ],
        };

    const query = this.userModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      return null;
    }

    return findDoc;
  }

  /** Resolves active non-admin user by public numeric playerId. */
  async findUserByPlayerId(
    playerId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    const query = this.userModel.findOne({
      playerId,
      accStatus: UserAccStatus.ACTIVE,
      ...NOT_ADMIN_FILTER,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      return null;
    }

    return findDoc;
  }

  /**
   * Active, non-staff player whose Username equals `name`, ignoring case
   * (Friend System R1: exact match only, no partial search).
   */
  async findActiveByUsername(
    name: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    const exact = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!exact) return null;
    const query = this.userModel.findOne({
      firstName: { $regex: `^${exact}$`, $options: 'i' },
      accStatus: UserAccStatus.ACTIVE,
      ...NOT_ADMIN_FILTER,
    });
    if (projection) query.select(projection);
    return await query.lean();
  }

  /** Player id lookup that still returns blocked accounts (admins stay hidden). */
  async findStatusByPlayerId(
    playerId: string,
  ): Promise<Pick<MongoEntity<User>, '_id' | 'accStatus'> | null> {
    if (!playerId) return null;

    const findDoc = await this.userModel
      .findOne({ playerId, ...NOT_ADMIN_FILTER })
      .select({ accStatus: 1 })
      .lean();

    return findDoc;
  }

  /** Player by public id in any status, blocked included (staff stay hidden). */
  async findPlayerByPlayerId(
    playerId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    if (!playerId) return null;
    const query = this.userModel.findOne({ playerId, ...NOT_ADMIN_FILTER });
    if (projection) query.select(projection);
    return await query.lean();
  }

  /** Batch load by _id with optional active-only and projection. */
  async findByIds(
    ids: string[],
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User>[]> {
    if (ids.length === 0) return [];

    const query = this.userModel.find({
      _id: { $in: ids },
      ...(all ? {} : { accStatus: UserAccStatus.ACTIVE }),
      ...NOT_ADMIN_FILTER,
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Maps a 10-digit playerId string to Mongo _id when it exists. */
  async isValidPlayerId(playerId: string): Promise<string | null> {
    if (!/^\d{10}$/.test(playerId)) return null;
    const doc = await this.userModel.exists({ playerId });
    return doc !== null ? doc._id.toString() : null;
  }

  /** Name or playerId search with friend-request exclusions and relevance scoring. */
  async search(
    user_id: string,
    text: string,
    limit: number = 100,
    page: number = 1,
    projection?: MongoProjection,
  ): Promise<{ data: UserDocument[]; total: number }> {
    const skip = (page - 1) * limit;
    const searchText = text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const userAllFriendReqDoc =
      await this.friendReqService.findByUserId(user_id);

    const ignoreUsers: Types.ObjectId[] =
      userAllFriendReqDoc.data.length > 0
        ? userAllFriendReqDoc.data.map((req) => {
            if (String(req.senderId) === user_id) {
              return new Types.ObjectId(req.receiverId);
            } else {
              return new Types.ObjectId(req.senderId);
            }
          })
        : [];

    const isPlayerId = await this.isValidPlayerId(searchText);

    if (isPlayerId) {
      const findQuery: Record<string, any>[] = [
        {
          _id: {
            $ne: new Types.ObjectId(user_id),
            $nin: ignoreUsers,
            $eq: new Types.ObjectId(isPlayerId),
          },
        },
        { accStatus: UserAccStatus.ACTIVE },
        NOT_ADMIN_FILTER,
      ];

      const totalUsers = await this.userModel.countDocuments({
        $and: findQuery,
      });

      const query = this.userModel
        .find({ $and: findQuery })
        .limit(limit)
        .skip(skip);

      if (projection) {
        query.select(projection);
      }

      const findDocs = await query.lean();

      return {
        data: findDocs,
        total: totalUsers,
      };
    } else {
      const result = await this.userModel.aggregate([
        {
          $addFields: {
            score: {
              $switch: {
                branches: [
                  {
                    case: {
                      $eq: [
                        { $toLower: '$firstName' },
                        searchText.toLowerCase(),
                      ],
                    },
                    then: 3, // exact match
                  },
                  {
                    case: {
                      $regexMatch: {
                        input: { $toLower: '$firstName' },
                        regex: `^${searchText.toLowerCase()}`,
                      },
                    },
                    then: 2, // starts with
                  },
                  {
                    case: {
                      $regexMatch: {
                        input: { $toLower: '$firstName' },
                        regex: searchText.toLowerCase(),
                      },
                    },
                    then: 1, // contains
                  },
                ],
                default: 0,
              },
            },
          },
        },
        {
          $match: {
            score: { $gt: 0 },
            _id: { $ne: new Types.ObjectId(user_id), $nin: ignoreUsers },
            accStatus: UserAccStatus.ACTIVE,
            role: { $nin: [...STAFF_ROLES] },
          },
        },
        {
          $sort: {
            score: -1,
            firstName: 1,
          },
        },
        {
          $facet: {
            data:
              projection !== undefined
                ? [
                    {
                      $project: projection,
                    },
                    { $skip: skip },
                    { $limit: limit },
                  ]
                : [{ $skip: skip }, { $limit: limit }],
            totalCount: [
              {
                $count: 'count',
              },
            ],
          },
        },
      ]);

      // console.log('users-result-text: ', result);

      return {
        data: result[0].data,
        total: result[0].totalCount[0]?.count ?? 0,
      };
    }
  }

  /** Lists all non-admin users with optional field projection. */
  async findAll(projection?: MongoProjection): Promise<MongoEntity<User>[]> {
    const query = this.userModel.find(NOT_ADMIN_FILTER);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** True when the account exists and has `role: ADMIN` (admin website users only). */
  async isAdmin(userId: string): Promise<boolean> {
    if (!isValidObjectId(userId)) {
      return false;
    }

    const doc = await this.userModel
      .exists({ _id: userId, role: UserRole.ADMIN })
      .lean();

    return doc !== null;
  }

  /** Whether the user holds any of `roles`. */
  async hasAnyRole(userId: string, roles: UserRole[]): Promise<boolean> {
    if (!isValidObjectId(userId) || roles.length === 0) {
      return false;
    }

    const doc = await this.userModel
      .exists({ _id: userId, role: { $in: roles } })
      .lean();

    return doc !== null;
  }

  /** Staff role of the user, or null for players and unknown ids. */
  async findStaffRole(userId: string): Promise<UserRole | null> {
    if (!isValidObjectId(userId)) {
      return null;
    }

    const doc = await this.userModel
      .findOne({ _id: userId, role: { $in: [...STAFF_ROLES] } }, { role: 1 })
      .lean();

    return doc?.role ?? null;
  }

  /** What blocks an account (staff included): status, admin ban, role. */
  async findBlockState(
    userId: string,
  ): Promise<Pick<
    MongoEntity<User>,
    '_id' | 'accStatus' | 'bannedAt' | 'role'
  > | null> {
    if (!isValidObjectId(userId)) return null;
    return await this.userModel
      .findOne({ _id: userId }, { accStatus: 1, bannedAt: 1, role: 1 })
      .lean();
  }

  /**
   * Customer Support rule 17: a ban is a suspension case. Blocks the account
   * and clears the legacy admin ban marker (`bannedAt`), so a Reverse on the
   * case's appeal reinstates it (rule 20). True when the account exists.
   */
  async blockForSuspension(userId: string): Promise<boolean> {
    if (!isValidObjectId(userId)) return false;
    const res = await this.userModel.updateOne(
      { _id: userId },
      {
        $set: {
          accStatus: UserAccStatus.BLOCKED,
          liveStatus: UserLiveStatus.OFFLINE,
          bannedAt: null,
        },
      },
    );
    return res.matchedCount === 1;
  }

  /**
   * BF34a NEW-11 Unblock: clears the legacy admin ban marker (`bannedAt`).
   * True when a marker was cleared.
   */
  async clearLegacyBan(userId: string): Promise<boolean> {
    if (!isValidObjectId(userId)) return false;
    const res = await this.userModel.updateOne(
      { _id: userId, bannedAt: { $ne: null } },
      { $set: { bannedAt: null } },
    );
    return res.modifiedCount === 1;
  }

  /** First names of staff accounts by _id (support thread authors). */
  async findStaffNames(ids: string[]): Promise<Map<string, string>> {
    const valid = ids.filter((id) => isValidObjectId(id));
    if (valid.length === 0) return new Map();
    const rows = await this.userModel
      .find(
        { _id: { $in: valid }, role: { $in: [...STAFF_ROLES] } },
        { firstName: 1 },
      )
      .lean();
    return new Map(rows.map((r) => [String(r._id), r.firstName ?? '']));
  }

  /** Full-document update by _id; returns updated mongoose doc. */
  async update(id: string, data: UpdateUserDto): Promise<UserDocument | null> {
    return await this.userModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  /** Lobby mode card (LC-R26): stores the Captain's SELECT choice. */
  async setSelectedMode(
    id: string,
    mode: string,
  ): Promise<UserDocument | null> {
    return await this.userModel.findByIdAndUpdate(
      id,
      { $set: { selectedMode: mode } },
      { returnDocument: 'after' },
    );
  }

  /**
   * Promotes OFFLINE (or a missing status) to ONLINE.
   * Leaves IN_GAME, IN_ROOM, and IN_PRIVATE_ROOM unchanged so a reconnect
   * cannot overwrite a friend who is already in a match or lobby.
   */
  /** BF16: sets `storeCountry` when it differs (null = unchanged or unknown id). */
  async setStoreCountry(
    id: string,
    country: string,
  ): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.userModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id), storeCountry: { $ne: country } },
      { $set: { storeCountry: country } },
      { returnDocument: 'after' },
    );
  }

  async setLiveStatusIfOffline(id: string): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;

    return this.userModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(id),
        $or: [
          { liveStatus: UserLiveStatus.OFFLINE },
          { liveStatus: null },
          { liveStatus: { $exists: false } },
        ],
      },
      { $set: { liveStatus: UserLiveStatus.ONLINE } },
      { returnDocument: 'after' },
    );
  }

  /** Atomic $inc on wallet stats and optional liveStatus $set. */
  async incrementWallet(
    id: string,
    inc: {
      totalXp?: number;
      totalCoins?: number;
      totalDriftScore?: number;
    },
    set?: { liveStatus?: UserLiveStatus },
  ): Promise<UserDocument | null> {
    const update: Record<string, unknown> = {};
    const $inc: Record<string, number> = {};
    const $set: Record<string, unknown> = {};

    if (inc.totalXp) $inc.totalXp = inc.totalXp;
    if (inc.totalCoins) $inc.totalCoins = inc.totalCoins;
    if (inc.totalDriftScore) $inc.totalDriftScore = inc.totalDriftScore;
    if (set?.liveStatus !== undefined) $set.liveStatus = set.liveStatus;

    if (Object.keys($inc).length) update.$inc = $inc;
    if (Object.keys($set).length) update.$set = $set;
    if (!Object.keys(update).length) {
      return this.userModel.findById(id);
    }

    // LXP stops at Level 50 (M08 B3): same writes as one pipeline that
    // clamps totalXp at the cap (never lowers a total already above it).
    if (($inc.totalXp ?? 0) > 0) {
      const stage: Record<string, unknown> = {
        totalXp: UserRepository.cappedXpExpr($inc.totalXp),
      };
      for (const [field, by] of Object.entries($inc)) {
        if (field !== 'totalXp') {
          stage[field] = { $add: [{ $ifNull: [`$${field}`, 0] }, by] };
        }
      }
      for (const [field, value] of Object.entries($set)) {
        stage[field] = { $literal: value };
      }
      return this.userModel.findByIdAndUpdate(id, [{ $set: stage }], {
        returnDocument: 'after',
        updatePipeline: true,
      });
    }

    return this.userModel.findByIdAndUpdate(id, update, {
      returnDocument: 'after',
    });
  }

  /** max(old, min(old + delta, cap)): adds LXP up to the Level 50 total. */
  static cappedXp(old: number, delta: number): number {
    return Math.max(old, Math.min(old + delta, MAX_TOTAL_LXP));
  }

  private static cappedXpExpr(delta: number): Record<string, unknown> {
    return {
      $let: {
        vars: { old: { $ifNull: ['$totalXp', 0] } },
        in: {
          $max: [
            '$$old',
            { $min: [{ $add: ['$$old', delta] }, MAX_TOTAL_LXP] },
          ],
        },
      },
    };
  }

  /**
   * +1 `completedMatches` once per matchId. The matchId goes into a capped
   * recent list in the same write, so a replayed settle is a no-op (null).
   */
  async recordCompletedMatch(
    id: string,
    matchId: string,
  ): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;

    return this.userModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(id),
        recentCompletedMatchIds: { $ne: matchId },
      },
      {
        $inc: { completedMatches: 1 },
        $push: {
          recentCompletedMatchIds: {
            $each: [matchId],
            $slice: -RECENT_COMPLETED_MATCH_IDS_CAP,
          },
        },
      },
      { returnDocument: 'after' },
    );
  }

  /** M19: the last server-settled completed match and its outcome (LOB-06 card). */
  async setLastMatch(
    id: string,
    last: { matchId: string; outcome: string | null; at: Date },
  ): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;

    return this.userModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id) },
      { $set: { lastMatch: last } },
      { returnDocument: 'after' },
    );
  }

  /** Marks the guest link prompt as shown. Null when it was already marked. */
  async markLinkPromptDismissed(id: string): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;

    return this.userModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id), linkPromptDismissedAt: null },
      { $set: { linkPromptDismissedAt: new Date() } },
      { returnDocument: 'after' },
    );
  }

  /** Wallet currency field on the user document. */
  /** Users field projected from a ledger asset (RC, RG, LXP). */
  static walletField(
    currency: 'RC' | 'RG' | 'LXP',
  ): 'totalRc' | 'totalRg' | 'totalXp' {
    if (currency === 'LXP') return 'totalXp';
    return currency === 'RC' ? 'totalRc' : 'totalRg';
  }

  /**
   * Atomically adjust RC/RG. Debits require sufficient balance ($gte check).
   * Returns null when user missing or debit would overdraw.
   */
  async adjustWalletBalance(
    id: string,
    currency: 'RC' | 'RG' | 'LXP',
    delta: number,
    session?: ClientSession,
    opts: { allowNegative?: boolean } = {},
  ): Promise<{ balanceBefore: number; balanceAfter: number } | null> {
    const field = UserRepository.walletField(currency);
    const filter: Record<string, unknown> = { _id: id };

    // LXP credits clamp at the Level 50 total (M08 B3).
    if (currency === 'LXP' && delta > 0) {
      const before = await this.userModel.findOneAndUpdate(
        filter,
        [{ $set: { totalXp: UserRepository.cappedXpExpr(delta) } }],
        { returnDocument: 'before', session, updatePipeline: true },
      );
      if (!before) return null;
      const balanceBefore = before.totalXp ?? 0;
      return {
        balanceBefore,
        balanceAfter: UserRepository.cappedXp(balanceBefore, delta),
      };
    }

    // A debit needs the full amount on the balance. Only an RG pack refund
    // (M18b) may take RG below zero; a negative balance then refuses every
    // debit until a credit fills it.
    if (delta < 0 && !opts.allowNegative) {
      filter[field] = { $gte: -delta };
    }

    const updated = await this.userModel.findOneAndUpdate(
      filter,
      { $inc: { [field]: delta } },
      { returnDocument: 'after', session },
    );

    if (!updated) {
      return null;
    }

    const balanceAfter = updated[field];
    return { balanceBefore: balanceAfter - delta, balanceAfter };
  }

  /**
   * Raises level/levelTarget (+ isMaxLevel) only when the new level is strictly
   * greater and the LXP still reaches it (a voided match may have taken LXP
   * back since the caller read it, BF69).
   */
  async setLevelIfHigher(
    id: string,
    level: number,
    levelTarget: number,
  ): Promise<UserDocument | null> {
    return this.userModel.findOneAndUpdate(
      {
        _id: id,
        level: { $lt: level },
        totalXp: { $gte: cumulativeLxp(level) },
      },
      { $set: { level, levelTarget, isMaxLevel: level >= LEVEL_CAP } },
      { returnDocument: 'after' },
    );
  }

  /**
   * BF69: lowers the level to the one `totalXp` reaches. Only while the LXP is
   * still `totalXp` and the stored level is higher; null otherwise.
   */
  async lowerLevel(
    id: string,
    totalXp: number,
    level: number,
    levelTarget: number,
  ): Promise<UserDocument | null> {
    return this.userModel.findOneAndUpdate(
      { _id: id, totalXp, level: { $gt: level } },
      { $set: { level, levelTarget, isMaxLevel: level >= LEVEL_CAP } },
      { returnDocument: 'after' },
    );
  }

  /** Player accounts (staff excluded), e.g. the denominator of ADM-46 tier-reach %. */
  async countPlayers(): Promise<number> {
    return this.userModel.countDocuments(NOT_ADMIN_FILTER);
  }

  /** Hard-deletes the user document by _id. */
  async delete(id: string): Promise<UserDocument | null> {
    return await this.userModel.findByIdAndDelete(id);
  }
}
