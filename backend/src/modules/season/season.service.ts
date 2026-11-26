import {
  Inject,
  Injectable,
  InternalServerErrorException,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { SeasonRepository } from './repositories/season.repository';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Season } from './schemas/season.schema';
import { RedisService } from '../redis/redis.service';

const NO_ACTIVE_SEASON_MESSAGE = 'no active season found!!';
const SEASON_ENDED_MESSAGE = 'season ended!!';

@Injectable()
export class SeasonService implements OnModuleInit {
  constructor(
    private readonly seasonRepo: SeasonRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /**
   * The API starts only when an admin-managed season is active.
   * A database or Redis failure also stops startup.
   * BF19 (Maulik §73): an active season whose end date has passed no longer
   * stops startup. Season numbers and resets follow `season_calendar`
   * (ClockService), so the API logs a warning and starts.
   */
  async onModuleInit() {
    try {
      const active = await this.seasonRepo.findActive();
      if (!active.length) {
        console.log(NO_ACTIVE_SEASON_MESSAGE);
        process.exit(1);
      }

      const season = active[0];
      if (!this.isEndDateAfterToday(season.endDate)) {
        console.warn(
          `${SEASON_ENDED_MESSAGE} seasonId ${season.seasonId} ended; starting anyway (season_calendar decides the season)`,
        );
      }

      await this.redisService.set('season:list:active', active);
    } catch (error) {
      console.log('Season bootstrap failed:', error);
      process.exit(1);
    }
  }

  /** True when the season end calendar day is today or later. Time of day is ignored. */
  private isEndDateAfterToday(
    endDate: Date | string | undefined,
    timeZone?: string,
    now: Date = new Date(),
  ): boolean {
    const end = this.calendarDayNumber(endDate, timeZone);
    const today = this.calendarDayNumber(now, timeZone);
    if (end === null || today === null) return false;
    return end >= today;
  }

  /** YYYYMMDD in the season timezone so only the calendar date is compared. */
  private calendarDayNumber(
    value: Date | string | undefined,
    timeZone?: string,
  ): number | null {
    if (value === undefined || value === null) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;

    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = Number(parts.find((part) => part.type === 'year')?.value);
    const month = Number(parts.find((part) => part.type === 'month')?.value);
    const day = Number(parts.find((part) => part.type === 'day')?.value);
    if (!year || !month || !day) return null;
    return year * 10000 + month * 100 + day;
  }

  /** Single active season for RankXP / missions. */
  /**
   * Ensures seasonId=1 exists, is the only active season, and warms Redis.
   * Safe to call on every boot (idempotent).
   */
  // async ensureTempActiveSeason(): Promise<MongoEntity<Season>> {
  //   let season = await this.seasonRepo.findBySeasonId(TEMP_SEASON_ID);

  //   if (!season) {
  //     const created = await this.seasonRepo.create({
  //       seasonId: TEMP_SEASON_ID,
  //       name: { ...TEMP_SEASON_NAME },
  //       startDate: new Date(),
  //       endDate: TEMP_SEASON_END_DATE,
  //       totalWeeks: 8,
  //       isActive: true,
  //     });
  //     season = created.toObject() as MongoEntity<Season>;
  //   } else if (!season.isActive) {
  //     await this.seasonRepo.setActiveBySeasonId(TEMP_SEASON_ID, true);
  //     season = {
  //       ...season,
  //       isActive: true,
  //     };
  //   }

  //   await this.seasonRepo.deactivateAllExcept(TEMP_SEASON_ID);
  //   await this.invalidateListCaches();
  //   await this.redisService.del(`season:seasonId:${TEMP_SEASON_ID}`);
  //   if (season._id) {
  //     await this.redisService.del(`season:${String(season._id)}`);
  //   }

  //   const active = await this.seasonRepo.requireBySeasonId(TEMP_SEASON_ID);
  //   await this.redisService.set(`season:seasonId:${TEMP_SEASON_ID}`, active);
  //   await this.redisService.set('season:list:active', [active]);
  //   return active;
  // }

  /** Single active season for RankXP / future BP. Throws if none. */
  async requireActiveSeason(): Promise<MongoEntity<Season>> {
    const { data } = await this.findActive();
    if (!data.length) {
      throw new InternalServerErrorException(NO_ACTIVE_SEASON_MESSAGE);
    }
    return data[0];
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
}
