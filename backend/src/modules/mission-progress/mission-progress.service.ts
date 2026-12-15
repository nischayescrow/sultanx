import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { MissionProgressRepository } from './repositories/mission-progress.repository';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
import { MissionService } from '../mission/mission.service';
import {
  CreateMissionProgressDto,
  MissionProgressItemDto,
  UpdateMissionProgressDto,
} from './dto/mission-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MissionProgress } from './schemas/mission-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { MissionProgressStatus } from '../mission/types/mission.type';

@Injectable()
export class MissionProgressService {
  constructor(
    private readonly progressRepo: MissionProgressRepository,
    private readonly seasonService: SeasonService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => MissionService))
    private readonly missionService: MissionService,
  ) {}

  /** Maps internal model shape to client or engine format. */
  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    const plain =
      typeof doc.toObject === 'function'
        ? doc.toObject({ depopulate: true })
        : { ...doc };
    if (plain._id != null) {
      plain._id = String(
        typeof plain._id?.toHexString === 'function'
          ? plain._id.toHexString()
          : plain._id,
      );
    }
    if (plain.userId != null) {
      plain.userId = String(
        typeof plain.userId?.toHexString === 'function'
          ? plain.userId.toHexString()
          : plain.userId,
      );
    }
    return plain;
  }

  /** Clears Redis cache keys after catalog or config changes. */
  private async invalidateListCaches() {
    await this.redisService.delPattern('missionProgress:list:all:*');
  }

  /** Internal: refresh user list cache. */
  private async refreshUserListCache(userId: string) {
    const docs = await this.progressRepo.findByUserId(userId);
    await this.redisService.set(`missionProgress:user:${userId}`, docs);
  }

  /** Internal: write through progress. */
  private async writeThroughProgress(doc: any) {
    const cacheDoc = this.toCacheDoc(doc);
    const id = String(cacheDoc._id);
    const userId = String(cacheDoc.userId);
    const seasonId = cacheDoc.seasonId;

    await Promise.all([
      this.redisService.set(`missionProgress:${id}`, cacheDoc),
      this.redisService.set(
        `missionProgress:user:${userId}:season:${seasonId}`,
        cacheDoc,
      ),
      this.refreshUserListCache(userId),
      this.invalidateListCaches(),
    ]);
  }

  /** Removes document(s) and related cache entries. */
  private async deleteProgressCaches(
    id: string,
    userId: string,
    seasonId?: number,
  ) {
    const ops: Promise<unknown>[] = [
      this.redisService.del(`missionProgress:${id}`),
      this.refreshUserListCache(userId),
      this.invalidateListCaches(),
    ];

    if (seasonId !== undefined) {
      ops.push(
        this.redisService.del(
          `missionProgress:user:${userId}:season:${seasonId}`,
        ),
      );
    } else {
      ops.push(
        this.redisService.delPattern(
          `missionProgress:user:${userId}:season:*`,
        ),
      );
    }

    await Promise.all(ops);
  }

  /**
   * Active catalog missionIds for a season (excludes deleted + inactive).
   * Used only when shaping API responses — DB progress rows are never deleted.
   */
  private async getVisibleMissionIds(
    seasonId: number,
  ): Promise<Set<number>> {
    const { data } = await this.missionService.findBySeasonId(seasonId);
    return new Set((data ?? []).map((m) => m.missionId));
  }

  /**
   * Strip progress rows for missions that were deleted or set inactive.
   * Full progress remains in Mongo for when admin reactivates / for sync.
   */
  private async omitHiddenProgressItems<
    T extends { seasonId: number; progress?: Array<{ missionId: number }> },
  >(doc: T): Promise<T> {
    const visible = await this.getVisibleMissionIds(doc.seasonId);
    return {
      ...doc,
      progress: (doc.progress ?? []).filter((p) =>
        visible.has(p.missionId),
      ),
    } as T;
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<MissionProgress> }> {
    try {
      if (!projection) {
        const cached = await this.redisService.get(`missionProgress:${id}`);
        if (cached) {
          return {
            data: await this.omitHiddenProgressItems(JSON.parse(cached)),
          };
        }
      }

      const findDoc = await this.progressRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`missionProgress:${id}`, findDoc);
      }

      return { data: await this.omitHiddenProgressItems(findDoc) };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
  ): Promise<{ data: MongoEntity<MissionProgress>[] }> {
    try {
      const cacheKey = `missionProgress:user:${userId}`;
      const cached = await this.redisService.get(cacheKey);
      const docs = cached
        ? (JSON.parse(cached) as MongoEntity<MissionProgress>[])
        : await this.progressRepo.findByUserId(userId);

      if (!cached) {
        await this.redisService.set(cacheKey, docs);
      }

      const data = await Promise.all(
        docs.map((doc) => this.omitHiddenProgressItems(doc)),
      );
      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Internal: full progress including rows for deleted/inactive missions.
   * Board sync / evaluator must keep those rows untouched in Mongo.
   */
  async findByUserAndSeasonOrNull(
    userId: string,
    seasonId: number,
  ): Promise<MongoEntity<MissionProgress> | null> {
    try {
      const cacheKey = `missionProgress:user:${userId}:season:${seasonId}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }

      const doc = await this.progressRepo.findByUserAndSeason(userId, seasonId);
      if (!doc) {
        return null;
      }

      await this.redisService.set(cacheKey, doc);
      return doc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By User And Season. */
  async findByUserAndSeason(
    userId: string,
    seasonId: number,
  ): Promise<{ data: MongoEntity<MissionProgress> }> {
    try {
      const doc = await this.findByUserAndSeasonOrNull(userId, seasonId);
      if (!doc) {
        throw new NotFoundException(
          'Mission progress not found for this user and season',
        );
      }
      return { data: await this.omitHiddenProgressItems(doc) };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<MissionProgress>[]; total: number }> {
    try {
      const cacheKey = `missionProgress:list:all:${limit}:${page}`;
      const cached = await this.redisService.get(cacheKey);
      const result = cached
        ? (JSON.parse(cached) as {
            data: MongoEntity<MissionProgress>[];
            total: number;
          })
        : await this.progressRepo.findAll(limit, page);

      if (!cached) {
        await this.redisService.set(cacheKey, result);
      }

      return {
        total: result.total,
        data: await Promise.all(
          result.data.map((doc) => this.omitHiddenProgressItems(doc)),
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async create(createDto: CreateMissionProgressDto) {
    try {
      await this.seasonService.findBySeasonId(createDto.seasonId);

      const existing = await this.progressRepo.findByUserAndSeason(
        createDto.userId,
        createDto.seasonId,
      );
      if (existing) {
        throw new BadRequestException(
          'Mission progress already exists for this user and season',
        );
      }

      this.assertUniqueMissionIds(createDto.progress);

      const created = await this.progressRepo.create(createDto);
      await this.writeThroughProgress(created);
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateDto: UpdateMissionProgressDto) {
    try {
      const payload = removeUndefined<UpdateMissionProgressDto>(updateDto);

      if (payload.seasonId !== undefined) {
        await this.seasonService.findBySeasonId(payload.seasonId);
      }

      this.assertUniqueMissionIds(payload.progress);

      const current = await this.progressRepo.findById(id);

      if (payload.userId || payload.seasonId !== undefined) {
        const userId = payload.userId ?? String(current.userId);
        const seasonId = payload.seasonId ?? current.seasonId;
        const existing = await this.progressRepo.findByUserAndSeason(
          userId,
          seasonId,
        );
        if (existing && String(existing._id) !== id) {
          throw new BadRequestException(
            'Mission progress already exists for this user and season',
          );
        }
      }

      const updated = await this.progressRepo.update(id, payload);

      // If ownership/season changed, drop the old season key then write-through new
      if (
        String(current.userId) !== String(updated.userId) ||
        current.seasonId !== updated.seasonId
      ) {
        await Promise.all([
          this.redisService.del(
            `missionProgress:user:${String(current.userId)}:season:${current.seasonId}`,
          ),
          this.refreshUserListCache(String(current.userId)),
        ]);
      }

      await this.writeThroughProgress(updated);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Replaces entire collection contents (seed/migration). */
  async replaceProgress(id: string, progress: MissionProgressItemDto[]) {
    try {
      this.assertUniqueMissionIds(progress);
      const updated = await this.progressRepo.replaceProgress(id, progress);
      await this.writeThroughProgress(updated);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Upsert Progress Item. */
  async upsertProgressItem(
    id: string,
    item: MissionProgressItemDto,
    opts?: { writeThrough?: boolean },
  ) {
    try {
      const updated = await this.progressRepo.upsertProgressItem(id, item);
      if (opts?.writeThrough !== false)
        await this.writeThroughProgress(updated);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Status-only changes of several rows in one write (the board's window
   * sync), each with its `expectedStatuses` guard. Pass writeThrough: false
   * to batch with other writes and call writeThrough once after them.
   */
  async updateProgressItemStatuses(
    id: string,
    rows: Array<{
      missionId: number;
      status: MissionProgressStatus;
      expectedStatuses?: MissionProgressStatus[];
    }>,
    opts?: { writeThrough?: boolean },
  ) {
    const updated = await this.progressRepo.updateProgressItemStatuses(
      id,
      rows,
    );
    if (updated && opts?.writeThrough !== false) {
      await this.writeThroughProgress(updated);
    }
    return updated;
  }

  /**
   * The cache write-through of one saved document, once after a batch of
   * writes made with writeThrough: false. Each write-through also clears the
   * list caches with a keyspace scan, so one per batch, never one per row.
   */
  async writeThrough(doc: unknown) {
    if (doc) await this.writeThroughProgress(doc);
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
  ) {
    try {
      const updated = await this.progressRepo.updateProgressItemStatus(
        id,
        missionId,
        fields,
        options,
      );
      if (!updated) {
        return null;
      }
      await this.writeThroughProgress(updated);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteById(id: string) {
    try {
      const deleted = await this.progressRepo.delete(id);
      await this.deleteProgressCaches(
        id,
        String(deleted.userId),
        deleted.seasonId,
      );
      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(userId: string) {
    try {
      const docs = await this.progressRepo.findByUserId(userId);
      const result = await this.progressRepo.deleteByUserId(userId);
      await Promise.all(
        docs.map((doc) =>
          this.deleteProgressCaches(String(doc._id), userId, doc.seasonId),
        ),
      );
      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Bulk seed insert without per-doc Redis writes. */
  async createManyForSeed(rows: CreateMissionProgressDto[]) {
    try {
      const result = await this.progressRepo.createMany(rows);
      await this.invalidateListCaches();
      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Find Existing User Ids For Season. */
  async findExistingUserIdsForSeason(seasonId: number): Promise<Set<string>> {
    const ids = await this.progressRepo.findUserIdsBySeason(seasonId);
    return new Set(ids);
  }

  /** Drop season cache keys so next board read hits Mongo. */
  async invalidateUserSeasonCache(userId: string, seasonId: number) {
    await this.redisService.del(
      `missionProgress:user:${userId}:season:${seasonId}`,
    );
  }

  /** Internal: assert unique mission ids. */
  private assertUniqueMissionIds(progress?: MissionProgressItemDto[]) {
    if (!progress?.length) return;
    const ids = progress.map((p) => p.missionId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        'progress contains duplicate missionId values',
      );
    }
  }
}
