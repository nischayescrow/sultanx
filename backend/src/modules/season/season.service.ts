import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { SeasonRepository } from './repositories/season.repository';
import { CreateSeasonDto, UpdateSeasonDto } from './dto/season.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Season } from './schemas/season.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { RedisService } from '../redis/redis.service';
import {
  TEMP_SEASON_END_DATE,
  TEMP_SEASON_ID,
  TEMP_SEASON_NAME,
} from './season.constants';

@Injectable()
export class SeasonService implements OnModuleInit {
  constructor(
    private readonly seasonRepo: SeasonRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** Bootstraps module data on Nest startup. */
  async onModuleInit() {
    try {
      await this.ensureTempActiveSeason();
    } catch (error) {
      console.log('Season bootstrap failed:', error);
      process.exit(1);
    }
  }

  /** Clears Redis cache keys after catalog or config changes. */
  private async invalidateListCaches() {
    await Promise.all([
      this.redisService.del('season:list:active'),
      this.redisService.delPattern('season:list:all:*'),
    ]);
  }

  /** Clears Redis cache keys after catalog or config changes. */
  private async invalidateCache(id: string, seasonId?: number) {
    const ops: Promise<unknown>[] = [
      this.redisService.del(`season:${id}`),
      this.invalidateListCaches(),
    ];

    if (seasonId !== undefined) {
      ops.push(this.redisService.del(`season:seasonId:${seasonId}`));
    }

    await Promise.all(ops);
  }

  /**
   * Ensures seasonId=1 exists, is the only active season, and warms Redis.
   * Safe to call on every boot (idempotent).
   */
  async ensureTempActiveSeason(): Promise<MongoEntity<Season>> {
    let season = await this.seasonRepo.findBySeasonId(TEMP_SEASON_ID);

    if (!season) {
      const created = await this.seasonRepo.create({
        seasonId: TEMP_SEASON_ID,
        name: { ...TEMP_SEASON_NAME },
        startDate: new Date(),
        endDate: TEMP_SEASON_END_DATE,
        timezone: 'Asia/Riyadh',
        weekDurationDays: 7,
        totalWeeks: 8,
        isActive: true,
      });
      season = created.toObject() as MongoEntity<Season>;
    } else if (!season.isActive) {
      await this.seasonRepo.setActiveBySeasonId(TEMP_SEASON_ID, true);
      season = {
        ...season,
        isActive: true,
      };
    }

    await this.seasonRepo.deactivateAllExcept(TEMP_SEASON_ID);
    await this.invalidateListCaches();
    await this.redisService.del(`season:seasonId:${TEMP_SEASON_ID}`);
    if (season._id) {
      await this.redisService.del(`season:${String(season._id)}`);
    }

    const active = await this.seasonRepo.requireBySeasonId(TEMP_SEASON_ID);
    await this.redisService.set(`season:seasonId:${TEMP_SEASON_ID}`, active);
    await this.redisService.set('season:list:active', [active]);
    return active;
  }

  /** Single active season for RankXP / future BP. Throws if none. */
  async requireActiveSeason(): Promise<MongoEntity<Season>> {
    const { data } = await this.findActive();
    if (!data.length) {
      throw new NotFoundException('No active season found');
    }
    return data[0];
  }

  /** When activating a season, deactivate all others first. */
  private async enforceSingleActiveIfNeeded(
    willBeActive: boolean | undefined,
    seasonId: number,
  ) {
    if (willBeActive === true) {
      await this.seasonRepo.deactivateAllExcept(seasonId);
    }
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Season> }> {
    try {
      if (!projection) {
        const cached = await this.redisService.get(`season:${id}`);
        if (cached) {
          return { data: JSON.parse(cached) };
        }
      }

      const findDoc = await this.seasonRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`season:${id}`, findDoc);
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
  ): Promise<{ data: MongoEntity<Season> }> {
    try {
      const cacheKey = `season:seasonId:${seasonId}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const findDoc = await this.seasonRepo.requireBySeasonId(seasonId);
      await this.redisService.set(cacheKey, findDoc);
      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Find Active. */
  async findActive(): Promise<{ data: MongoEntity<Season>[] }> {
    try {
      const cached = await this.redisService.get('season:list:active');
      if (cached) {
        return { data: JSON.parse(cached) };
      }

      const docs = await this.seasonRepo.findActive();
      await this.redisService.set('season:list:active', docs);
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
  ): Promise<{ data: MongoEntity<Season>[]; total: number }> {
    try {
      const cacheKey = `season:list:all:${limit}:${page}`;
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }

      const result = await this.seasonRepo.findAll(limit, page);
      await this.redisService.set(cacheKey, result);
      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async create(createSeasonDto: CreateSeasonDto) {
    try {
      if (createSeasonDto.endDate <= createSeasonDto.startDate) {
        throw new BadRequestException('endDate must be after startDate');
      }

      const existing = await this.seasonRepo.findBySeasonId(
        createSeasonDto.seasonId,
      );
      if (existing) {
        throw new BadRequestException(
          `Season with seasonId "${createSeasonDto.seasonId}" already exists`,
        );
      }

      if (createSeasonDto.isActive === true) {
        await this.enforceSingleActiveIfNeeded(
          true,
          createSeasonDto.seasonId,
        );
      }

      const created = await this.seasonRepo.create(createSeasonDto);
      await this.invalidateListCaches();
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateSeasonDto: UpdateSeasonDto) {
    try {
      const payload = removeUndefined<UpdateSeasonDto>(updateSeasonDto);

      if (payload.startDate && payload.endDate) {
        if (payload.endDate <= payload.startDate) {
          throw new BadRequestException('endDate must be after startDate');
        }
      } else if (payload.startDate || payload.endDate) {
        const current = await this.seasonRepo.findById(id);
        const start = payload.startDate ?? current.startDate;
        const end = payload.endDate ?? current.endDate;
        if (new Date(end) <= new Date(start)) {
          throw new BadRequestException('endDate must be after startDate');
        }
      }

      if (payload.seasonId !== undefined) {
        const existing = await this.seasonRepo.findBySeasonId(payload.seasonId);
        if (existing && String(existing._id) !== id) {
          throw new BadRequestException(
            `Season with seasonId "${payload.seasonId}" already exists`,
          );
        }
      }

      const current = await this.seasonRepo.findById(id);
      const nextSeasonId = payload.seasonId ?? current.seasonId;

      if (payload.isActive === true) {
        await this.enforceSingleActiveIfNeeded(true, nextSeasonId);
      }

      const updated = await this.seasonRepo.update(id, payload);

      await Promise.all([
        this.invalidateCache(id, current.seasonId),
        payload.seasonId !== undefined &&
        payload.seasonId !== current.seasonId
          ? this.redisService.del(`season:seasonId:${payload.seasonId}`)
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
      const deleted = await this.seasonRepo.delete(id);
      await this.invalidateCache(id, deleted.seasonId);
      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
