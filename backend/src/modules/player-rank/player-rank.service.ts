import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlayerRankRepository } from './repository/player-rank.repository';
import {
  PlayerRankConfigType,
  PlayerRankDocType,
} from './types/player-rank.type';
import { UserService } from '../user/user.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { PlayerRankName } from '../user/schemas/user.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataService } from '../gameData/gameData.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { PlayerRank } from './schemas/player-rank.schema';
import { removeUndefined } from '@/utils/helperFunctions';

export const PlayerRankConfig: PlayerRankConfigType[] = [
  { rank: PlayerRankName.SALIK, min: 0, max: 1499 },
  { rank: PlayerRankName.SAQR, min: 1500, max: 3199 },
  { rank: PlayerRankName.FURSAN, min: 3200, max: 5199 },
  { rank: PlayerRankName.AMEER, min: 5200, max: 7199 },
  { rank: PlayerRankName.MALIK, min: 7200, max: 8499 },
  { rank: PlayerRankName.SULTAN_X, min: 8500, max: 9000 },
];

@Injectable()
export class PlayerRankService {
  constructor(
    private readonly playerRankRepo: PlayerRankRepository,
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly mtPlDataService: MatchPlayerDataService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    try {
      const findPlayerRank = await this.playerRankRepo.findById(id, projection);

      return findPlayerRank;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByRank(
    rank: number,
    lang: Language,
    projection?: MongoProjection,
  ): Promise<Partial<PlayerRankDocType>> {
    try {
      if (!projection) {
        //Get data from redis if exists
        const getDataFromRedis = await this.redisService.get(
          `playerRank:${rank}:lang:${lang}`,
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
        // Store data in redis for 4 hr
        await this.redisService.set(`playerRank:${rank}:lang:${lang}`, data);
      }

      return removeUndefined(data);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
