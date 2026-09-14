import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MissionProgressRepository } from './repositories/mission-progress.repository';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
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
  ) {}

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

  private async invalidateListCaches() {
    await this.redisService.delPattern('missionProgress:list:all:*');
  }

  private async refreshUserListCache(userId: string) {
    const docs = await this.progressRepo.findByUserId(userId);
    await this.redisService.set(`missionProgress:user:${userId}`, docs);
  }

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

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<MissionProgress> }> {
    try {
      if (!projection) {
        const cached = await this.redisService.get(`missionProgress:${id}`);
        if (cached) {
          return { data: JSON.parse(cached) };
        }
      }

      const findDoc = await this.progressRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`missionProgress:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    userId: string,
  ): Promise<{ data: MongoEntity<MissionProgress>[] }> {
    try {
      const cacheKey = `missionProgress:user:${userId}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.progressRepo.findByUserId(userId);
      await this.redisService.set(cacheKey, docs);
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
      return { data: doc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<MissionProgress>[]; total: number }> {
    try {
      const cacheKey = `missionProgress:list:all:${limit}:${page}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }

      const result = await this.progressRepo.findAll(limit, page);
      await this.redisService.set(cacheKey, result);
      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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

  async upsertProgressItem(id: string, item: MissionProgressItemDto) {
    try {
      const updated = await this.progressRepo.upsertProgressItem(id, item);
      await this.writeThroughProgress(updated);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
  ) {
    try {
      const updated = await this.progressRepo.updateProgressItemStatus(
        id,
        missionId,
        fields,
      );
      await this.writeThroughProgress(updated);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
