import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameModeRepository } from './repository/gamemode.repository';
import {
  GameModeDoc,
  GameModeFindAllResType,
  GameModePayload,
  GameModeResDoc,
} from './types/gamemode.type';
import { CreateGameModeDto, UpdateGameModeDto } from './dto/createGameMode.dto';
import { GameMode, GameModeStatus } from './schemas/gameMode.schema';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { translate } from '@/utils/helperFunctions';

@Injectable()
export class GamemodeService {
  constructor(
    private readonly gameModeRepo: GameModeRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    withAllLang: boolean = false,
    projection?: MongoProjection,
  ) {
    try {
      let findDoc: MongoEntity<GameMode> | null = null;

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameModeData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<GameMode> = JSON.parse(getDataFromRedis);

          findDoc = data;
        }
      }

      if (!findDoc) {
        findDoc = await this.gameModeRepo.findById(id);
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameModeData:${id}`, findDoc);
      }

      if (withAllLang) {
        return {
          data: findDoc,
        };
      }

      const data: GameModeResDoc = {
        id: String(findDoc._id),
        name: translate(findDoc.name, Language.ENGLISH),
        identity: findDoc.identity,
        purpose: translate(findDoc.purpose, Language.ENGLISH),
        map: findDoc.map,
        players: findDoc.players,
        status: findDoc.status,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
  ): Promise<GameModeFindAllResType> {
    try {
      const findGameModes = await this.gameModeRepo.findAll(limit, page, all);

      // console.log('findGameModes', findGameModes);

      if (!findGameModes || findGameModes.total <= 0) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        const data: GameModeResDoc[] = findGameModes.modes.map((md) => ({
          id: md.id,
          name: md.name.en,
          identity: md.identity,
          purpose: md.purpose.en,
          map: md.map,
          players: md.players,
          status: md.status,
        }));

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

  async search(text: string, limit: number = 10, page: number = 1) {
    try {
      const findModes = await this.gameModeRepo.search(text, limit, page);

      if (!findModes || findModes.total <= 0) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        const data: GameModeResDoc[] = findModes.modes.map((md) => ({
          id: md.id,
          name: md.name.en,
          identity: md.identity,
          purpose: md.purpose.en,
          map: md.map,
          players: md.players,
          status: md.status,
        }));

        return {
          data,
          total: findModes.total,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createGameModeDto: CreateGameModeDto) {
    try {
      const findGameMode = await this.gameModeRepo.findByName(
        createGameModeDto.name,
      );

      if (findGameMode && findGameMode.length > 0) {
        throw new BadRequestException('Game mode with name already exist!');
      }

      const payload: GameModePayload = {
        name: {
          en: createGameModeDto.name,
          ar: await this.localService.translateText(
            createGameModeDto.name,
            Language.ARABIC,
          ),
        },
        identity: createGameModeDto.identity,
        purpose: {
          en: createGameModeDto.purpose,
          ar: await this.localService.translateText(
            createGameModeDto.purpose,
            Language.ARABIC,
          ),
        },
        map: createGameModeDto.map,
        players: createGameModeDto.players,
        status: createGameModeDto.status ?? GameModeStatus.NOTACTIVE,
      };

      await this.gameModeRepo.create(payload);

      // Remove cached value from redis
      await this.redisService.delPattern(`gameModeData:all:lang:*`);

      return {
        message: 'Game mode created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateGameModeDto: UpdateGameModeDto) {
    try {
      await this.findById(id);

      const payload: Partial<GameModePayload> = {};

      if (updateGameModeDto.name) {
        const findGameMode = await this.gameModeRepo.findByName(
          updateGameModeDto.name,
        );

        if (findGameMode && findGameMode.length > 1) {
          throw new BadRequestException('Game mode name already exist!');
        }

        payload.name = {
          en: updateGameModeDto.name,
          ar: await this.localService.translateText(
            updateGameModeDto.name,
            Language.ARABIC,
          ),
        };
      }

      if (updateGameModeDto.purpose) {
        payload.purpose = {
          en: updateGameModeDto.purpose,
          ar: await this.localService.translateText(
            updateGameModeDto.purpose,
            Language.ARABIC,
          ),
        };
      }

      if (updateGameModeDto.identity) {
        payload.identity = updateGameModeDto.identity;
      }

      if (updateGameModeDto.map) {
        payload.map = updateGameModeDto.map;
      }

      if (updateGameModeDto.players) {
        payload.players = updateGameModeDto.players;
      }

      if (updateGameModeDto.status !== undefined) {
        payload.status = updateGameModeDto.status;
      }

      await this.gameModeRepo.update(id, payload);

      // Remove cached value from redis
      await this.redisService.del(`gameModeData:${id}`);
      await this.redisService.delPattern(`matchPlayersData:user:*`);
      await this.redisService.delPattern(`gameModeData:all:lang:*`);

      return {
        message: 'Game mode updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      await this.gameModeRepo.delete(id);

      // Remove cached value from redis
      await this.redisService.del(`gameModeData:${id}`);
      await this.redisService.delPattern(`matchPlayersData:user:*`);
      await this.redisService.delPattern(`gameModeData:all:lang:*`);

      return {
        message: 'Game mode deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
