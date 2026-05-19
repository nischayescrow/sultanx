import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameModeRepository } from './gamemode.repository';
import { GameModeDoc, GameModeFindAllResType } from './types/gamemode.type';
import { GameModeDocument } from './schemas/gameMode.schema';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class GamemodeService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly gameModeRepo: GameModeRepository,
    private readonly localeService: LocalizationService,
    private readonly gamesettService: GameSettingService,
  ) {}

  async findById(id: string, all: boolean = false) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`gameModeData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: GameModeDoc = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findGameMode = await this.gameModeRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findGameMode) {
        throw new NotFoundException('Game mode do not found!');
      }

      const data: GameModeDoc = {
        id: findGameMode.id,
        name: findGameMode.name,
        identity: findGameMode.identity,
        purpose: findGameMode.purpose,
        map: findGameMode.map,
        players: findGameMode.players,
        status: findGameMode.status,
        createdAt: findGameMode.createdAt,
        updatedAt: findGameMode.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `gameModeData:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdentity(identity: string, all: boolean = false) {
    try {
      const findGameMode = await this.gameModeRepo.findByIdentity(
        identity,
        all,
      );

      // console.log('findById', findConfig);

      if (!findGameMode) {
        throw new NotFoundException('Game mode do not found!');
      }

      const data: GameModeDoc = {
        id: findGameMode.id,
        name: findGameMode.name,
        identity: findGameMode.identity,
        purpose: findGameMode.purpose,
        map: findGameMode.map,
        players: findGameMode.players,
        status: findGameMode.status,
        createdAt: findGameMode.createdAt,
        updatedAt: findGameMode.updatedAt,
      };

      return data;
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
  ): Promise<GameModeFindAllResType> {
    try {
      console.log('user_id: ', user_id);

      const userLang = user_id
        ? await this.gamesettService.getUserLang(user_id)
        : null;

      //Get data from redis if exist,
      // ======> if game mode is more then 10 we have change here in redis <======
      const getDataFromRedis = await this.redis.get(`gameModeData:all`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const cached: {
          data: Partial<GameModeDoc>[];
          total: number;
          page: number;
          limit: number;
        } = JSON.parse(getDataFromRedis);

        if (!userLang) {
          return cached;
        }

        cached.data = await Promise.all(
          cached.data.map(async (doc) => ({
            ...doc,
            name: await this.localeService.translate(
              `gameMode.modes.${doc.identity}.name`,
              userLang,
            ),
            purpose: await this.localeService.translate(
              `gameMode.modes.${doc.identity}.purpose`,
              userLang,
            ),
          })),
        );

        return cached;
      }

      const findGameModes = await this.gameModeRepo.findAll(limit, page, all);

      // console.log('findGameModes', findGameModes);

      if (!findGameModes || findGameModes.total <= 0) {
        throw new NotFoundException('Game mode do not found!');
      } else {
        let data: Partial<GameModeDoc>[] = findGameModes.modes.map((md) => ({
          id: md.id,
          name: md.name,
          identity: md.identity,
          purpose: md.purpose,
          map: md.map,
          players: md.players,
        }));

        //Store data in redis for 4 hr
        await this.redis.set(
          `gameModeData:all`,
          JSON.stringify({
            data,
            total: findGameModes.total,
            page,
            limit,
          }),
          'EX',
          4 * 60 * 60,
        );

        if (!userLang) {
          return {
            data,
            total: findGameModes.total,
            page,
            limit,
          };
        }

        data = await Promise.all(
          data.map(async (doc) => ({
            ...doc,
            name: await this.localeService.translate(
              `gameMode.modes.${doc.identity}.name`,
              userLang,
            ),
            purpose: await this.localeService.translate(
              `gameMode.modes.${doc.identity}.purpose`,
              userLang,
            ),
          })),
        );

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
