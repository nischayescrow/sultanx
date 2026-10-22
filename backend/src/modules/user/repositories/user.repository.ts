import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, PipelineStage, Types } from 'mongoose';
import { Language, MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { CreateUserDto, UpdateUserDto } from '../dto/create-user.dto';
import {
  STAFF_ROLES,
  User,
  UserAccStatus,
  UserDocument,
  UserRole,
} from '../schemas/user.schema';
import {
  PushCountFilter,
  PushRecipient,
  UserBrief,
  UserPayload,
} from '../types/user.type';

interface UserListResult {
  data: MongoEntity<User>[];
  total: number;
}

@Injectable()
export class UserRepository {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  async create(data: CreateUserDto | UserPayload): Promise<MongoEntity<User>> {
    const user = await this.userModel.create(data);
    return user.toObject();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.userModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findByPlayerId(playerId: string): Promise<MongoEntity<User> | null> {
    return this.userModel.findOne({ playerId: playerId.trim() }).lean();
  }

  /**
   * Players only: staff accounts (shared roles 1–7, M26a) are listed on
   * Staff & roles (ADM-47), not here. Also leaves out the caller.
   */
  private excludeSelfFilter(excludeUserId?: string): Record<string, unknown> {
    const players = { role: { $nin: STAFF_ROLES } };
    if (!excludeUserId || !isValidObjectId(excludeUserId)) {
      return players;
    }

    return { ...players, _id: { $ne: new Types.ObjectId(excludeUserId) } };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
    excludeUserId?: string,
  ): Promise<UserListResult> {
    const filter = this.excludeSelfFilter(excludeUserId);
    const query = this.userModel.find(filter).sort({ createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.userModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
    excludeUserId?: string,
  ): Promise<UserListResult> {
    const searchText = text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const skip = page * limit;
    const matchConditions: Record<string, unknown>[] = [];
    const selfFilter = this.excludeSelfFilter(excludeUserId);

    if (isValidObjectId(searchText)) {
      matchConditions.push({ _id: new Types.ObjectId(searchText) });
    } else if (/^\d{10}$/.test(text.trim())) {
      matchConditions.push({ playerId: text.trim() });
    } else {
      matchConditions.push(
        { firstName: { $regex: searchText, $options: 'i' } },
        { lastName: { $regex: searchText, $options: 'i' } },
      );
    }

    const findQuery = {
      $and: [{ $or: matchConditions }, selfFilter],
    };

    const query = this.userModel
      .find(findQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.userModel.countDocuments(findQuery),
    ]);

    return { data, total };
  }

  async findAllIds(): Promise<Types.ObjectId[]> {
    const users = await this.userModel.find({}, { _id: 1 }).lean();
    return users.map((user) => user._id);
  }

  async update(id: string, data: UpdateUserDto): Promise<MongoEntity<User>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const payload = removeUndefined(data) as UserPayload;
    const updated = await this.userModel
      .findByIdAndUpdate(id, payload, { returnDocument: 'after' })
      .lean();

    if (!updated) {
      throwNotFoundException('User not found!', id);
    }

    return updated;
  }

  async deleteById(id: string): Promise<MongoEntity<User>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const deleted = await this.userModel.findByIdAndDelete(id).lean();

    if (!deleted) {
      throwNotFoundException('User not found!', id);
    }

    return deleted;
  }

  async hasAdmin(): Promise<boolean> {
    return !!(await this.userModel.exists({ role: UserRole.ADMIN }));
  }

  async findExistingIds(ids: string[]): Promise<string[]> {
    const objectIds = this.toObjectIds(ids);
    if (!objectIds.length) return [];

    const rows = await this.userModel
      .find({ _id: { $in: objectIds } }, { _id: 1 })
      .lean();

    return rows.map((row) => String(row._id));
  }

  /** Staff accounts (shared roles 1–7), newest first (ADM-47). */
  async findStaff(): Promise<MongoEntity<User>[]> {
    return this.userModel
      .find({ role: { $in: STAFF_ROLES } })
      .sort({ createdAt: -1 })
      .lean<MongoEntity<User>[]>();
  }

  /** Sets a staff role; only the `role` field changes (ADM-47). */
  async setRole(id: string, role: UserRole): Promise<void> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }
    await this.userModel.updateOne({ _id: id }, { $set: { role } });
  }

  async findBriefByIds(ids: string[]): Promise<UserBrief[]> {
    const objectIds = this.toObjectIds(ids);
    if (!objectIds.length) return [];

    const rows = await this.userModel
      .find(
        { _id: { $in: objectIds } },
        { playerId: 1, firstName: 1, lastName: 1, accStatus: 1, fid: 1 },
      )
      .lean();

    return rows.map((row) => ({
      id: String(row._id),
      playerId: row.playerId,
      firstName: row.firstName ?? null,
      lastName: row.lastName ?? null,
      accStatus: row.accStatus,
      hasToken: typeof row.fid === 'string' && row.fid.length > 0,
    }));
  }

  async countForPush(filter: PushCountFilter): Promise<number> {
    if (filter.userIds && filter.userIds.length === 0) return 0;
    if (this.needsRelationLookup(filter)) {
      const rows = await this.userModel.aggregate<{ total: number }>([
        ...this.pushPipeline(filter),
        { $count: 'total' },
      ]);
      return rows[0]?.total ?? 0;
    }
    return this.userModel.countDocuments(this.pushFilter(filter));
  }

  async previewPlayers(
    filter: Record<string, unknown>,
    limit: number,
  ): Promise<{
    count: number;
    players: {
      id: string;
      playerId: string;
      firstName: string | null;
      lastName: string | null;
    }[];
  }> {
    const query = {
      accStatus: UserAccStatus.ACTIVE,
      role: { $nin: STAFF_ROLES },
      ...filter,
    };
    const [count, rows] = await Promise.all([
      this.userModel.countDocuments(query),
      this.userModel
        .find(query, { playerId: 1, firstName: 1, lastName: 1 })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean<
          {
            _id: Types.ObjectId;
            playerId: string;
            firstName: string | null;
            lastName: string | null;
          }[]
        >(),
    ]);
    return {
      count,
      players: rows.map((row) => ({
        id: String(row._id),
        playerId: row.playerId,
        firstName: row.firstName ?? null,
        lastName: row.lastName ?? null,
      })),
    };
  }

  async listForPush(
    filter: PushCountFilter & { limit: number },
  ): Promise<UserBrief[]> {
    if (filter.userIds && filter.userIds.length === 0) return [];

    const projection = {
      playerId: 1,
      firstName: 1,
      lastName: 1,
      accStatus: 1,
      fid: 1,
    };
    const rows = this.needsRelationLookup(filter)
      ? await this.userModel.aggregate<{
          _id: Types.ObjectId;
          playerId: string;
          firstName: string | null;
          lastName: string | null;
          accStatus: UserAccStatus;
          fid: string | null;
        }>([
          ...this.pushPipeline(filter),
          { $sort: { playerId: 1, _id: 1 } },
          { $limit: filter.limit },
          { $project: projection },
        ])
      : await this.userModel
          .find(this.pushFilter(filter), projection)
          .sort({ playerId: 1, _id: 1 })
          .limit(filter.limit)
          .lean();

    return rows.map((row) => ({
      id: String(row._id),
      playerId: row.playerId,
      firstName: row.firstName ?? null,
      lastName: row.lastName ?? null,
      accStatus: row.accStatus,
      hasToken: typeof row.fid === 'string' && row.fid.length > 0,
    }));
  }

  async findPushRecipientBatch(
    filter: PushCountFilter & { limit: number },
  ): Promise<PushRecipient[]> {
    if (filter.userIds && filter.userIds.length === 0) return [];

    const rows = this.needsRelationLookup(filter)
      ? await this.userModel.aggregate<{
          _id: Types.ObjectId;
          playerId: string;
          fid: string | null;
        }>([
          ...this.pushPipeline(filter),
          { $sort: { _id: 1 } },
          { $limit: filter.limit },
          { $project: { playerId: 1, fid: 1 } },
        ])
      : await this.userModel
          .find(this.pushFilter(filter), { playerId: 1, fid: 1 })
          .sort({ _id: 1 })
          .limit(filter.limit)
          .lean();

    const recipients: PushRecipient[] = [];
    for (const row of rows) {
      if (typeof row.fid !== 'string' || row.fid.length === 0) continue;
      recipients.push({
        id: String(row._id),
        playerId: row.playerId,
        fid: row.fid,
      });
    }
    return recipients;
  }

  async findPushRecipientsByIds(ids: string[]): Promise<PushRecipient[]> {
    return this.findPushRecipientBatch({
      userIds: ids,
      activeOnly: true,
      withToken: true,
      excludeAdmins: false,
      limit: ids.length || 1,
    });
  }

  async clearFids(ids: string[]): Promise<void> {
    const objectIds = this.toObjectIds(ids);
    if (!objectIds.length) return;

    await this.userModel.updateMany(
      { _id: { $in: objectIds } },
      { $set: { fid: null } },
    );
  }

  private toObjectIds(ids: string[]): Types.ObjectId[] {
    return [...new Set(ids.filter((id) => isValidObjectId(id)))].map(
      (id) => new Types.ObjectId(id),
    );
  }

  private pushFilter(filter: PushCountFilter): Record<string, unknown> {
    const query: Record<string, unknown> = {};

    if (filter.activeOnly) {
      query.accStatus = UserAccStatus.ACTIVE;
    }

    if (filter.withToken) {
      query.fid = { $type: 'string', $gt: '' };
    }

    if (filter.excludeAdmins) {
      query.role = { $nin: STAFF_ROLES };
    }

    if (filter.createdSince) {
      query.createdAt = { $gte: filter.createdSince };
    }

    if (filter.activityWindows?.length) {
      query.$or = filter.activityWindows.map((window) => ({
        updatedAt: { $gte: window.start, $lt: window.end },
      }));
    }

    if (filter.ranks?.length) {
      query.rank = { $in: filter.ranks };
    }

    if (filter.levelMin != null || filter.levelMax != null) {
      const level: Record<string, number> = {};
      if (filter.levelMin != null) level.$gte = filter.levelMin;
      if (filter.levelMax != null) level.$lte = filter.levelMax;
      query.level = level;
    }

    if (filter.inactiveBefore) {
      query.updatedAt = { $lte: filter.inactiveBefore };
    }

    if (filter.platform != null) {
      query.primaryPlatform = filter.platform;
    }

    if (filter.tutorialIncomplete) {
      query.tutorialProgress = 0;
    }

    const idClause: Record<string, unknown> = {};
    if (filter.userIds) {
      idClause.$in = this.toObjectIds(filter.userIds);
    }
    if (filter.afterId && isValidObjectId(filter.afterId)) {
      idClause.$gt = new Types.ObjectId(filter.afterId);
    }
    if (Object.keys(idClause).length > 0) {
      query._id = idClause;
    }

    return query;
  }

  private needsRelationLookup(filter: PushCountFilter): boolean {
    return (
      filter.notInCrew === true ||
      filter.language === Language.ENGLISH ||
      filter.language === Language.ARABIC
    );
  }

  private pushPipeline(filter: PushCountFilter): PipelineStage[] {
    const stages: PipelineStage[] = [{ $match: this.pushFilter(filter) }];

    if (filter.notInCrew) {
      stages.push(
        {
          $lookup: {
            from: 'crew-members',
            localField: '_id',
            foreignField: 'userId',
            pipeline: [{ $limit: 1 }, { $project: { _id: 1 } }],
            as: 'crewHit',
          },
        },
        { $match: { crewHit: { $size: 0 } } },
      );
    }

    if (
      filter.language === Language.ENGLISH ||
      filter.language === Language.ARABIC
    ) {
      stages.push({
        $lookup: {
          from: 'gameSetting',
          localField: '_id',
          foreignField: 'userId',
          pipeline: [
            { $project: { language: '$gameplay.language' } },
            { $limit: 1 },
          ],
          as: 'setting',
        },
      });

      if (filter.language === Language.ARABIC) {
        stages.push({ $match: { 'setting.language': Language.ARABIC } });
      } else {
        stages.push({
          $match: {
            $or: [
              { setting: { $size: 0 } },
              { 'setting.language': { $ne: Language.ARABIC } },
            ],
          },
        });
      }
    }

    return stages;
  }

  static walletField(currency: 'RC' | 'RG'): 'totalRc' | 'totalRg' {
    return currency === 'RC' ? 'totalRc' : 'totalRg';
  }

  async adjustWalletBalance(
    id: string,
    currency: 'RC' | 'RG',
    delta: number,
  ): Promise<{ balanceBefore: number; balanceAfter: number } | null> {
    const field = UserRepository.walletField(currency);
    const filter: Record<string, unknown> = { _id: id };

    if (delta < 0) {
      filter[field] = { $gte: -delta };
    }

    const updated = await this.userModel.findOneAndUpdate(
      filter,
      { $inc: { [field]: delta } },
      { returnDocument: 'after' },
    );

    if (!updated) {
      return null;
    }

    const balanceAfter = updated[field];
    return { balanceBefore: balanceAfter - delta, balanceAfter };
  }
}
