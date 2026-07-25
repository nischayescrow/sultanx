import { BadRequestException, Injectable } from '@nestjs/common';
import { SeasonRepository } from './repositories/season.repository';
import { CreateSeasonDto, UpdateSeasonDto } from './dto/season.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Season } from './schemas/season.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class SeasonService {
  constructor(
    private readonly seasonRepo: SeasonRepository,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateListCaches() {
    await Promise.all([
      this.redisService.del('season:list:active'),
      this.redisService.delPattern('season:list:all:*'),
    ]);
  }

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

      const created = await this.seasonRepo.create(createSeasonDto);
      await this.invalidateListCaches();
      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
