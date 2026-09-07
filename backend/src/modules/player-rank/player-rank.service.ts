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

  async findCatalogByRank(
    rank: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    return this.playerRankRepo.findByRankNo(rank, projection);
  }

  async findByRank(
    rank: number,
    lang: Language,
    projection?: MongoProjection,
  ): Promise<Partial<PlayerRankDocType>> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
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

  async invalidateRankCache(rank: number) {
    await this.redisService.delLangKeys(playerRankLangCachePrefix(rank));
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>[]> {
    return this.playerRankRepo.findAll(projection);
  }
}
