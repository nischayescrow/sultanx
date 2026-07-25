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

  private async invalidateListCaches() {
    await this.redisService.delPattern('missionProgress:list:all:*');
  }

  private async invalidateUserCaches(userId: string, seasonId?: number) {
    const ops: Promise<unknown>[] = [
      this.redisService.del(`missionProgress:user:${userId}`),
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

  private async invalidateCache(
    id: string,
    userId?: string,
    seasonId?: number,
  ) {
    await Promise.all([
      this.redisService.del(`missionProgress:${id}`),
      userId
        ? this.invalidateUserCaches(userId, seasonId)
        : this.invalidateListCaches(),
    ]);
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

  async findByUserAndSeason(
    userId: string,
    seasonId: number,
  ): Promise<{ data: MongoEntity<MissionProgress> }> {
    try {
      const cacheKey = `missionProgress:user:${userId}:season:${seasonId}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const doc = await this.progressRepo.findByUserAndSeason(userId, seasonId);
      if (!doc) {
        throw new NotFoundException(
          'Mission progress not found for this user and season',
        );
      }

      await this.redisService.set(cacheKey, doc);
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
      await this.invalidateUserCaches(createDto.userId, createDto.seasonId);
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
      await Promise.all([
        this.invalidateCache(
          id,
          String(current.userId),
          current.seasonId,
        ),
        this.invalidateCache(
          id,
          String(updated.userId),
          updated.seasonId,
        ),
      ]);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async replaceProgress(id: string, progress: MissionProgressItemDto[]) {
    try {
      const current = await this.progressRepo.findById(id);
      this.assertUniqueMissionIds(progress);
      const updated = await this.progressRepo.replaceProgress(id, progress);
      await this.invalidateCache(
        id,
        String(current.userId),
        current.seasonId,
      );
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async upsertProgressItem(id: string, item: MissionProgressItemDto) {
    try {
      const current = await this.progressRepo.findById(id);
      const updated = await this.progressRepo.upsertProgressItem(id, item);
      await this.invalidateCache(
        id,
        String(current.userId),
        current.seasonId,
      );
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
      const current = await this.progressRepo.findById(id);
      const updated = await this.progressRepo.updateProgressItemStatus(
        id,
        missionId,
        fields,
      );
      await this.invalidateCache(
        id,
        String(current.userId),
        current.seasonId,
      );
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const deleted = await this.progressRepo.delete(id);
      await this.invalidateCache(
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
