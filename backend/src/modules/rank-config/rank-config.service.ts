import {
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { RankConfigRepository } from './repository/rank-config.repository';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { RankConfig } from './schemas/rank-config.schema';
import { RankConfigConstants } from './types/rank-config.types';
import { buildDefaultRankConfigPayload } from './defaults/default-rank-config';
import {
  RANK_CONFIG_ACTIVE_CACHE_KEY,
  RANK_CONFIG_LIST_PATTERN,
  rankConfigByIdCacheKey,
  rankConfigListCacheKey,
} from './rank-config.cache';

@Injectable()
export class RankConfigService implements OnModuleInit {
  constructor(
    private readonly rankConfigRepo: RankConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  /** Bootstraps module data on Nest startup. */
  async onModuleInit() {
    try {
      await this.ensureActiveConfig();
    } catch (error) {
      console.log('RankConfig bootstrap failed:', error);
      process.exit(1);
    }
  }

  /** Ensures one ACTIVE RankXP rules doc exists and warms Redis. */
  async ensureActiveConfig(): Promise<RankConfigConstants> {
    let active = await this.rankConfigRepo.findActive();
    if (!active) {
      const created = await this.rankConfigRepo.create(
        /** Pure helper assembling input for downstream services. */
        buildDefaultRankConfigPayload(1),
      );
      active = created.toObject() as MongoEntity<RankConfig>;
    }

    await this.redisService.set(RANK_CONFIG_ACTIVE_CACHE_KEY, active);
    return active;
  }

  /** Clears Redis cache keys after catalog or config changes. */
  async invalidateCaches(id?: string) {
    const ops: Promise<unknown>[] = [
      this.redisService.del(RANK_CONFIG_ACTIVE_CACHE_KEY),
      this.redisService.delPattern(RANK_CONFIG_LIST_PATTERN),
    ];
    if (id) {
      ops.push(this.redisService.del(rankConfigByIdCacheKey(id)));
    }
    await Promise.all(ops);
  }

  /** Refreshes hot Redis keys from Mongo. */
  async warmActiveCache() {
    const activeDocs = await this.rankConfigRepo.findAllActive();
    if (!activeDocs.length) {
      await this.ensureActiveConfig();
      return;
    }
    await this.redisService.set(RANK_CONFIG_ACTIVE_CACHE_KEY, activeDocs[0]);
  }

  /** Get Active for API or internal callers. */
  async getActive(): Promise<RankConfigConstants> {
    const cached = await this.redisService.get(RANK_CONFIG_ACTIVE_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached) as RankConfigConstants;
    }

    const active = await this.rankConfigRepo.findActive();
    if (!active) {
      return this.ensureActiveConfig();
    }

    await this.redisService.set(RANK_CONFIG_ACTIVE_CACHE_KEY, active);
    return active;
  }

  /** Get Xp Per Sub Tier for API or internal callers. */
  async getXpPerSubTier(rank: number): Promise<number> {
    const config = await this.getActive();
    const tier = config.ladder.find((t) => t.rank === rank);
    if (!tier) {
      throw new NotFoundException(`Ladder tier not found for rank ${rank}`);
    }
    return tier.xpPerSubTier;
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<RankConfig> }> {
    if (!projection) {
      const cached = await this.redisService.get(rankConfigByIdCacheKey(id));
      if (cached) {
        return { data: JSON.parse(cached) };
      }
    }

    const findDoc = await this.rankConfigRepo.findById(id, projection);
    if (!projection) {
      await this.redisService.set(rankConfigByIdCacheKey(id), findDoc);
    }
    return { data: findDoc };
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 20,
    page = 0,
  ): Promise<{ data: MongoEntity<RankConfig>[]; total: number }> {
    const cacheKey = rankConfigListCacheKey(limit, page);
    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
    const result = await this.rankConfigRepo.findAll(limit, page);
    await this.redisService.set(cacheKey, result);
    return result;
  }
}
