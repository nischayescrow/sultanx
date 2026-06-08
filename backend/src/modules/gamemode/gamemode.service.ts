import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { GameModeRepository } from './gamemode.repository';
import {
  GameModeDoc,
  GameModeFindAllResType,
  GameModeResDoc,
} from './types/gamemode.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { GameSettingService } from '../game-setting/game-setting.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';

@Injectable()
export class GamemodeService {
  constructor(
    private readonly gameModeRepo: GameModeRepository,
    private readonly gamesettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string, all: boolean = false) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `gameModeData:${id}`,
      );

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
      await this.redisService.set(`gameModeData:${id}`, data);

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
    user_id: string,
  ): Promise<GameModeFindAllResType> {
    try {
      const userLang = await this.gamesettService.getUserLang(user_id);

      //Get data from redis if exist,
      // ======> if game mode is more then 10 we have change here in redis <======
      const getDataFromRedis = await this.redisService.get(
        `gameModeData:all:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const cached: GameModeFindAllResType = JSON.parse(getDataFromRedis);

        return cached;
      }

      const findGameModes = await this.gameModeRepo.findAll(limit, page, all);

      // console.log('findGameModes', findGameModes);

      if (!findGameModes || findGameModes.total <= 0) {
        throw new NotFoundException('Game mode do not found!');
      } else {
        let data: GameModeResDoc[] = await Promise.all(
          findGameModes.modes.map(async (md) => ({
            id: md.id,
            name: await this.localService.translate(md.name, userLang),
            identity: md.identity,
            purpose: await this.localService.translate(md.purpose, userLang),
            map: md.map,
            players: md.players,
          })),
        );

        //Store data in redis for 4 hr
        await this.redisService.set(`gameModeData:all:lang:${userLang}`, {
          data,
          total: findGameModes.total,
          page,
          limit,
        });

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
