import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { MongoEntity } from '@/types/common.type';
import { RankConfigRepository } from './repository/rank-config.repository';
import { RedisService } from '../redis/redis.service';
import { RankConfig } from './schemas/rank-config.schema';
import { RankConfigConstants } from './types/rank-config.types';
import { RANK_CONFIG_ACTIVE_CACHE_KEY } from './rank-config.cache';

const NO_ACTIVE_RANK_CONFIG_MESSAGE = 'No active rank config';

@Injectable()
export class RankConfigService implements OnModuleInit {
  constructor(
    private readonly rankConfigRepo: RankConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  /**
   * The API starts only when an admin-managed rank config is already active.
   * A database or Redis failure also stops startup.
   */
  async onModuleInit() {
    let active: MongoEntity<RankConfig> | null;
    try {
      active = await this.rankConfigRepo.findActive();
    } catch (error) {
      console.log('RankConfig bootstrap failed:', error);
      process.exit(1);
    }

    if (!active) {
      console.log(NO_ACTIVE_RANK_CONFIG_MESSAGE);
      process.exit(1);
    }

    try {
      await this.redisService.set(RANK_CONFIG_ACTIVE_CACHE_KEY, active);
    } catch (error) {
      console.log('RankConfig bootstrap failed:', error);
      process.exit(1);
    }
  }

  /** Active RankXP rules. Admin owns the document and clears this cache. */
  async getActive(): Promise<RankConfigConstants> {
    const cached = await this.redisService.get(RANK_CONFIG_ACTIVE_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached) as RankConfigConstants;
    }

    const active = await this.rankConfigRepo.findActive();
    if (!active) {
      throw new InternalServerErrorException(NO_ACTIVE_RANK_CONFIG_MESSAGE);
    }

    await this.redisService.set(RANK_CONFIG_ACTIVE_CACHE_KEY, active);
    return active;
  }

  /** XP required to clear one sub-tier of the given full rank. */
  async getXpPerSubTier(rank: number): Promise<number> {
    const config = await this.getActive();
    const tier = config.ladder.find((t) => t.rank === rank);
    if (!tier) {
      throw new NotFoundException(`Ladder tier not found for rank ${rank}`);
    }
    return tier.xpPerSubTier;
  }
}
