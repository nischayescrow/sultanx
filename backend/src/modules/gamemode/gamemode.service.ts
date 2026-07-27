import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { GameModeRepository } from './repository/gamemode.repository';
import {
  GameModeDoc,
  GameModeFindAllResType,
  GameModeResDoc,
} from './types/gamemode.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameMode } from './schemas/gameMode.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class GamemodeService implements OnModuleInit {
  constructor(
    private readonly gameModeRepo: GameModeRepository,
    private readonly gamesettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async onModuleInit() {
    try {
      await Promise.all([
        this.findAll(100, 0, false, undefined, Language.ENGLISH),
        this.findAll(100, 0, false, undefined, Language.ARABIC),
      ]);
    } catch (error) {
      console.log(error);
      process.exit(1);
    }
  }

  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameMode> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameModeData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<GameMode> = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findGameMode = await this.gameModeRepo.findById(
        id,
        all,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameModeData:${id}`, findGameMode);
      }

      return {
        data: findGameMode,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdentity(
    identity: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    try {
      const findGameMode = await this.gameModeRepo.findByIdentity(
        identity,
        all,
        projection,
      );

      return findGameMode;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
    user_id?: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<GameModeFindAllResType> {
    try {
      const userLang = user_id
        ? await this.gamesettService.getUserLang(user_id)
        : lang;

      if (!projection) {
        //Get data from redis if exist,
        // ======> if game mode is more then 10 we have change here in redis <======
        const getDataFromRedis = await this.redisService.get(
          `gameModeData:all:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          const cached: GameModeFindAllResType = JSON.parse(getDataFromRedis);

          return cached;
        }
      }

      const findGameModes = await this.gameModeRepo.findAll(
        limit,
        page,
        all,
        projection,
      );

      // console.log('findGameModes', findGameModes);

      if (!findGameModes || findGameModes.total <= 0) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        let data: Partial<GameModeResDoc>[] = await Promise.all(
          findGameModes.data.map(async (md) => {
            const response: Partial<GameModeResDoc> = {
              id: String(md._id),
              name: this.localService.translate(md.name, userLang),
              identity: md.identity,
              purpose: this.localService.translate(md.purpose, userLang),
              map: md.map,
              players: md.players,
            };

            return removeUndefined<Partial<GameModeResDoc>>(response);
          }),
        );

        if (!projection) {
          //Store data in redis for 4 hr
          await this.redisService.set(`gameModeData:all:lang:${userLang}`, {
            data,
            total: findGameModes.total,
            page,
            limit,
          });
        }

        return {
          data,
          total: findGameModes.total,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
