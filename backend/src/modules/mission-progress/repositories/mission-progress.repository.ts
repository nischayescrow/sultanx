import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  MissionProgress,
  MissionProgressDocument,
  MissionProgressItem,
} from '../schemas/mission-progress.schema';
import {
  CreateMissionProgressDto,
  MissionProgressItemDto,
  UpdateMissionProgressDto,
} from '../dto/mission-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MissionProgressStatus } from '../../mission/types/mission.type';

@Injectable()
export class MissionProgressRepository {
  constructor(
    @InjectModel(MissionProgress.name)
    private readonly progressModel: Model<MissionProgressDocument>,
  ) {}

  /** Maps internal model shape to client or engine format. */
  private toProgressItem(item: MissionProgressItemDto): MissionProgressItem {
    return {
      missionId: item.missionId,
      type: item.type,
      count: item.count ?? 0,
      stateCount: item.stateCount ?? 0,
      status: item.status ?? MissionProgressStatus.ACTIVE,
      claimedAt: item.claimedAt ?? null,
      gameDataTrnxId: item.gameDataTrnxId
        ? new Types.ObjectId(item.gameDataTrnxId)
        : null,
    };
  }

  /** Persists a new document from the DTO payload. */
  async create(
    data: CreateMissionProgressDto,
  ): Promise<MissionProgressDocument> {
    const doc = new this.progressModel({
      userId: new Types.ObjectId(data.userId),
      seasonId: data.seasonId,
      progress: (data.progress ?? []).map((item) => this.toProgressItem(item)),
    });
    return await doc.save();
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MissionProgress>> {
    const query = this.progressModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Mission progress not found!');
    }

    return findDoc;
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MissionProgress>[]> {
    const query = this.progressModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ seasonId: -1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Queries records by By User And Season. */
  async findByUserAndSeason(
    userId: string,
    seasonId: number,
  ): Promise<MongoEntity<MissionProgress> | null> {
    return this.progressModel
      .findOne({
        userId: new Types.ObjectId(userId),
        seasonId,
      })
      .lean();
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<MissionProgress>[]; total: number }> {
    const skip = page * limit;
    const total = await this.progressModel.countDocuments({});

    const query = this.progressModel
      .find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();

    return { data, total };
  }

  /** Applies a partial update and returns the saved document. */
  async update(
    id: string,
    data: UpdateMissionProgressDto,
  ): Promise<MissionProgressDocument> {
    const payload: Record<string, unknown> = { ...data };

    if (data.userId) {
      payload.userId = new Types.ObjectId(data.userId);
    }

    if (data.progress) {
      payload.progress = data.progress.map((item) => this.toProgressItem(item));
    }

    const updated = await this.progressModel.findByIdAndUpdate(id, payload, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating mission progress!',
      );
    }

    return updated;
  }

  /** Replaces entire collection contents (seed/migration). */
  async replaceProgress(
    id: string,
    progress: MissionProgressItemDto[],
  ): Promise<MissionProgressDocument> {
    if (!id || !Types.ObjectId.isValid(id)) {
      throw new NotFoundException(
        `Mission progress id is invalid: "${id}"`,
      );
    }

    try {
      const updated = await this.progressModel.findByIdAndUpdate(
        id,
        {
          $set: {
            progress: progress.map((item) => this.toProgressItem(item)),
          },
        },
        { returnDocument: 'after', runValidators: true },
      );

      if (!updated) {
        throw new NotFoundException(
          `Mission progress "${id}" not found while replacing progress`,
        );
      }

      return updated;
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }
      console.error('replaceProgress failed', { id, error });
      throw new InternalServerErrorException(
        'Error occured while updating mission progress!',
      );
    }
  }

  /** Upsert Progress Item. */
  async upsertProgressItem(
    id: string,
    item: MissionProgressItemDto,
  ): Promise<MissionProgressDocument> {
    const existing = await this.progressModel.findOne({
      _id: id,
      'progress.missionId': item.missionId,
    });

    let updated: MissionProgressDocument | null;
    const mapped = this.toProgressItem(item);

    if (existing) {
      updated = await this.progressModel.findOneAndUpdate(
        { _id: id, 'progress.missionId': item.missionId },
        {
          $set: {
            'progress.$.type': mapped.type,
            'progress.$.count': mapped.count,
            'progress.$.stateCount': mapped.stateCount,
            'progress.$.status': mapped.status,
            'progress.$.claimedAt': mapped.claimedAt,
            'progress.$.gameDataTrnxId': mapped.gameDataTrnxId,
          },
        },
        { returnDocument: 'after' },
      );
    } else {
      updated = await this.progressModel.findByIdAndUpdate(
        id,
        { $push: { progress: mapped } },
        { returnDocument: 'after' },
      );
    }

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while upserting mission progress item!',
      );
    }

    return updated;
  }

  /** Applies a partial update and returns the saved document. */
  async updateProgressItemStatus(
    id: string,
    missionId: number,
    fields: {
      status: MissionProgressStatus;
      claimedAt?: Date | null;
      gameDataTrnxId?: string | null;
      count?: number;
      stateCount?: number;
    },
    options?: {
      expectedStatus?: MissionProgressStatus;
      expectedStatuses?: MissionProgressStatus[];
      throwIfMissing?: boolean;
    },
  ): Promise<MissionProgressDocument | null> {
    const $set: Record<string, unknown> = {
      'progress.$.status': fields.status,
    };

    if (fields.claimedAt !== undefined) {
      $set['progress.$.claimedAt'] = fields.claimedAt;
    }

    if (fields.gameDataTrnxId !== undefined) {
      $set['progress.$.gameDataTrnxId'] = fields.gameDataTrnxId
        ? new Types.ObjectId(fields.gameDataTrnxId)
        : null;
    }

    if (fields.count !== undefined) {
      $set['progress.$.count'] = fields.count;
    }

    if (fields.stateCount !== undefined) {
      $set['progress.$.stateCount'] = fields.stateCount;
    }

    const expectedStatuses = options?.expectedStatuses?.length
      ? options.expectedStatuses
      : options?.expectedStatus
        ? [options.expectedStatus]
        : undefined;

    const filter: Record<string, unknown> = expectedStatuses
      ? {
          _id: id,
          progress: {
            $elemMatch: {
              missionId,
              status: { $in: expectedStatuses },
            },
          },
        }
      : { _id: id, 'progress.missionId': missionId };

    const updated = await this.progressModel.findOneAndUpdate(
      filter,
      { $set },
      { returnDocument: 'after' },
    );

    if (!updated) {
      if (options?.throwIfMissing === false) {
        return null;
      }
      throw new NotFoundException(
        `Mission progress item "${missionId}" not found!`,
      );
    }

    return updated;
  }

  /**
   * Status-only changes of several rows in one round trip (the board's window
   * sync). Each row keeps updateProgressItemStatus' guard: it changes only
   * while its status is one of `expectedStatuses`; a row that no longer
   * matches is skipped. Returns the document after the writes.
   */
  async updateProgressItemStatuses(
    id: string,
    rows: Array<{
      missionId: number;
      status: MissionProgressStatus;
      expectedStatuses?: MissionProgressStatus[];
    }>,
  ): Promise<MissionProgressDocument | null> {
    if (rows.length) {
      await this.progressModel.bulkWrite(
        rows.map((r) => ({
          updateOne: {
            filter: r.expectedStatuses?.length
              ? {
                  _id: id,
                  progress: {
                    $elemMatch: {
                      missionId: r.missionId,
                      status: { $in: r.expectedStatuses },
                    },
                  },
                }
              : { _id: id, 'progress.missionId': r.missionId },
            update: { $set: { 'progress.$.status': r.status } },
          },
        })),
        { ordered: true },
      );
    }
    return this.progressModel.findById(id);
  }

  /** Removes document(s) and related cache entries. */
  async delete(id: string): Promise<MissionProgressDocument> {
    const deleted = await this.progressModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting mission progress!',
      );
    }

    return deleted;
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    const result = await this.progressModel.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return { deletedCount: result.deletedCount ?? 0 };
  }

  /** Find User Ids By Season. */
  async findUserIdsBySeason(seasonId: number): Promise<string[]> {
    const docs = await this.progressModel
      .find({ seasonId }, { userId: 1 })
      .lean();
    return docs.map((d) => String(d.userId));
  }

  /** Bulk insert (seed). Skips Redis write-through — caller may invalidate. */
  async createMany(
    rows: CreateMissionProgressDto[],
  ): Promise<{ inserted: number }> {
    if (!rows.length) {
      return { inserted: 0 };
    }

    const docs = rows.map((data) => ({
      userId: new Types.ObjectId(data.userId),
      seasonId: data.seasonId,
      progress: (data.progress ?? []).map((item) => this.toProgressItem(item)),
    }));

    const inserted = await this.progressModel.insertMany(docs, {
      ordered: false,
    });
    return { inserted: inserted.length };
  }
}
