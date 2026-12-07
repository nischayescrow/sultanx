import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MissionRepository } from './repositories/mission.repository';
import { CreateMissionDto, UpdateMissionDto } from './dto/mission.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Mission } from './schemas/mission.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { GameDataService } from '../gameData/gameData.service';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class MissionService {
  constructor(
    private readonly missionRepo: MissionRepository,
    private readonly gameDataService: GameDataService,
    private readonly seasonService: SeasonService,
    private readonly redisService: RedisService,
  ) {}

  /** Clears Redis cache keys after catalog or config changes. */
  private async invalidateListCaches(seasonId?: number) {
    const ops: Promise<unknown>[] = [
      this.redisService.del('mission:list:active'),
      this.redisService.delPattern('mission:list:all:*'),
    ];

    if (seasonId !== undefined) {
      ops.push(
        this.redisService.del(`mission:list:season:${seasonId}`),
      );
    } else {
      ops.push(this.redisService.delPattern('mission:list:season:*'));
    }

    await Promise.all(ops);
  }

  /** Clears Redis cache keys after catalog or config changes. */
  private async invalidateCache(id: string, seasonId?: number) {
    await Promise.all([
      this.redisService.del(`mission:${id}`),
      this.invalidateListCaches(seasonId),
    ]);
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Mission> }> {
    try {
      if (!projection) {
        const cached = await this.redisService.get(`mission:${id}`);
        if (cached) {
          return { data: JSON.parse(cached) };
        }
      }

      const findDoc = await this.missionRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`mission:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By Season And Mission Id. */
  async findBySeasonAndMissionId(
    seasonId: number,
    missionId: number,
  ): Promise<{ data: MongoEntity<Mission> }> {
    try {
      const findDoc = await this.missionRepo.findBySeasonAndMissionId(
        seasonId,
        missionId,
      );
      if (!findDoc) {
        throw new NotFoundException(
          `Mission "${missionId}" not found in season "${seasonId}"`,
        );
      }
      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By Season Id. */
  async findBySeasonId(
    seasonId: number,
  ): Promise<{ data: MongoEntity<Mission>[] }> {
    try {
      await this.seasonService.findBySeasonId(seasonId);

      const cacheKey = `mission:list:season:${seasonId}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as MongoEntity<Mission>[];
        // Compass/manual imports bypass API cache invalidation — never trust
        // a cached empty catalog (common after seeding missions in Mongo).
        if (Array.isArray(parsed) && parsed.length > 0) {
          return { data: parsed };
        }
      }

      const docs = await this.missionRepo.findBySeasonId(seasonId);
      await this.redisService.set(cacheKey, docs);
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Bust list caches after manual Mongo imports / seed scripts. */
  async invalidateCatalogCaches(seasonId?: number) {
    await this.invalidateListCaches(seasonId);
  }

  /** Find Active. */
  async findActive(): Promise<{ data: MongoEntity<Mission>[] }> {
    try {
      const cached = await this.redisService.get('mission:list:active');
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.missionRepo.findActive();
      await this.redisService.set('mission:list:active', docs);
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<Mission>[]; total: number }> {
    try {
      const cacheKey = `mission:list:all:${limit}:${page}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }

      const result = await this.missionRepo.findAll(limit, page);
      await this.redisService.set(cacheKey, result);
      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async create(createMissionDto: CreateMissionDto) {
    try {
      await Promise.all([
        this.seasonService.findBySeasonId(createMissionDto.seasonId),
        this.gameDataService.findById(createMissionDto.rewardId),
      ]);

      const existing = await this.missionRepo.findBySeasonAndMissionId(
        createMissionDto.seasonId,
        createMissionDto.missionId,
      );
      if (existing) {
        throw new BadRequestException(
          `Mission "${createMissionDto.missionId}" already exists in season "${createMissionDto.seasonId}"`,
        );
      }

      const created = await this.missionRepo.create(createMissionDto);
      await this.invalidateListCaches(createMissionDto.seasonId);
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateMissionDto: UpdateMissionDto) {
    try {
      const payload = removeUndefined<UpdateMissionDto>(updateMissionDto);

      if (payload.seasonId !== undefined) {
        await this.seasonService.findBySeasonId(payload.seasonId);
      }

      if (payload.rewardId) {
        await this.gameDataService.findById(payload.rewardId);
      }

      const current = await this.missionRepo.findById(id);

      if (payload.missionId !== undefined || payload.seasonId !== undefined) {
        const seasonId = payload.seasonId ?? current.seasonId;
        const missionId = payload.missionId ?? current.missionId;
        const existing = await this.missionRepo.findBySeasonAndMissionId(
          seasonId,
          missionId,
        );
        if (existing && String(existing._id) !== id) {
          throw new BadRequestException(
            `Mission "${missionId}" already exists in season "${seasonId}"`,
          );
        }
      }

      const updated = await this.missionRepo.update(id, payload);
      await Promise.all([
        this.invalidateCache(id, current.seasonId),
        payload.seasonId !== undefined &&
        payload.seasonId !== current.seasonId
          ? this.invalidateListCaches(payload.seasonId)
          : Promise.resolve(),
      ]);
      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteById(id: string) {
    try {
      const deleted = await this.missionRepo.delete(id);
      await this.invalidateCache(id, deleted.seasonId);
      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
