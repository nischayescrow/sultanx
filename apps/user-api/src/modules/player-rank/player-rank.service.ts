import { Injectable } from '@nestjs/common';
import { PlayerRankRepository } from './repository/player-rank.repository';
import { PlayerRankDocType } from './types/player-rank.type';
import { RedisService } from '../redis/redis.service';
import {
  playerRankLangCacheKey,
  playerRankLangCachePrefix,
} from './player-rank.cache';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { PlayerRank } from './schemas/player-rank.schema';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class PlayerRankService {
  constructor(
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    try {
      return await this.playerRankRepo.findById(id, projection);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Find Catalog By Rank. */
  async findCatalogByRank(
    rank: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    return this.playerRankRepo.findByRankNo(rank, projection);
  }

  /** Queries records by By Rank. */
  async findByRank(
    rank: number,
    lang: Language,
    projection?: MongoProjection,
  ): Promise<Partial<PlayerRankDocType>> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          /** Player Rank Lang Cache Key. */
          playerRankLangCacheKey(rank, lang),
        );

        if (getDataFromRedis) {
          const data: Partial<PlayerRankDocType> = JSON.parse(getDataFromRedis);
          return data;
        }
      }

      const findPlayerRank = await this.playerRankRepo.findByRankNo(
        rank,
        projection,
      );

      const data: Partial<PlayerRankDocType> = {
        ...findPlayerRank,
        displayName: findPlayerRank?.displayName
          ? this.localService.translate(findPlayerRank.displayName, lang)
          : undefined,
      };

      if (!projection) {
        await this.redisService.set(playerRankLangCacheKey(rank, lang), data);
      }

      return removeUndefined(data);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Clears Redis cache keys after catalog or config changes. */
  async invalidateRankCache(rank: number) {
    await this.redisService.delLangKeys(playerRankLangCachePrefix(rank));
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>[]> {
    return this.playerRankRepo.findAll(projection);
  }
}
