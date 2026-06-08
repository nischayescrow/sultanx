import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RewardService } from '../reward/reward.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { PlayerRankRepository } from './repository/player-rank.repository';
import {
  PlayerRankConfigType,
  PlayerRankDocType,
  PlayerRankFullDocType,
} from './types/player-rank.type';
import { UserService } from '../user/user.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { PlayerRank } from '../user/schemas/user.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

export const PlayerRankConfig: PlayerRankConfigType[] = [
  { rank: PlayerRank.SALIK, min: 0, max: 1499 },
  { rank: PlayerRank.SAQR, min: 1500, max: 3199 },
  { rank: PlayerRank.FURSAN, min: 3200, max: 5199 },
  { rank: PlayerRank.AMEER, min: 5200, max: 7199 },
  { rank: PlayerRank.MALIK, min: 7200, max: 8499 },
  { rank: PlayerRank.SULTAN_X, min: 8500, max: 9000 },
];

@Injectable()
export class PlayerRankService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly rewardService: RewardService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly mtPlDataService: MatchPlayerDataService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      const findPlayerLevel = await this.playerRankRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player rank do not found!');
      }

      const data: PlayerRankFullDocType = {
        id: findPlayerLevel.id,
        rank: findPlayerLevel.rank,
        displayName: findPlayerLevel.displayName,
        xpToRank: findPlayerLevel.xpToRank,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByRank(rank: number, lang: Language) {
    try {
      //Get data from redis if exists
      const getDataFromRedis = await this.redisService.get(
        `playerRank:${rank}:lang:${lang}`,
      );

      if (getDataFromRedis) {
        const data: PlayerRankDocType = JSON.parse(getDataFromRedis);
        return { data };
      }

      const findPlayerRank = await this.playerRankRepo.findByRankNo(rank);

      // console.log('findById', findConfig);

      if (!findPlayerRank) {
        throw new NotFoundException('Player rank do not found!');
      }

      const data: PlayerRankDocType = {
        id: findPlayerRank.id,
        rank: findPlayerRank.rank,
        displayName: await this.localService.translate(
          findPlayerRank.displayName,
          lang,
        ),
        xpToRank: findPlayerRank.xpToRank,
        reward_id: findPlayerRank.reward_id,
        status: findPlayerRank.status,
      };

      // Store data in redis for 4 hr
      await this.redisService.set(`playerRank:${rank}:lang:${lang}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
