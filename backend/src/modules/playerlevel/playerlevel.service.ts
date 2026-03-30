import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreatePlayerlevelDto } from './dto/create-playerlevel.dto';
import { UpdatePlayerlevelDto } from './dto/update-playerlevel.dto';
import { PlayerLevelRepository } from './playerlevel.repository';
import {
  PlayerLevelDocument,
  PlayerLevelStatus,
} from './schemas/playerLevel.schema';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class PlayerlevelService {
  constructor(
    private readonly playerLevelRepo: PlayerLevelRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async findById(id: string, all: boolean = false) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`playerLevelData:${id}`);

      if (getDataFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findPlayerLevel = await this.playerLevelRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: Partial<PlayerLevelDocument> & { id: string } = {
        id: findPlayerLevel.id,
        level: findPlayerLevel.level,
        xpToLevel: findPlayerLevel.xpToLevel,
        displayName: findPlayerLevel.displayName,
        status: findPlayerLevel.status,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `playerLevelData:${id}`,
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

  async findAll(limit: number = 10, page: number = 0) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `playerLevelData:all:${limit}:${page}`,
      );

      if (getDataFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findPlayerLevels = await this.playerLevelRepo.findAll(limit, page);

      let data: Partial<PlayerLevelDocument> & { id: string }[] = [];

      if (
        findPlayerLevels &&
        findPlayerLevels.data &&
        findPlayerLevels.data.length > 0
      ) {
        data = findPlayerLevels.data.map((lvl) => ({
          id: lvl.id,
          level: lvl.level,
          xpToLevel: lvl.xpToLevel,
          displayName: lvl.displayName,
          status: lvl.status,
        }));

        //Store data in redis for 4 hr
        await this.redis.set(
          `playerLevelData:all:${limit}:${page}`,
          JSON.stringify({
            data,
            total: findPlayerLevels.total,
            page,
            limit,
          }),
          'EX',
          4 * 60 * 60,
        );

        return {
          data,
          total: findPlayerLevels.total,
          page,
          limit,
        };
      } else {
        return {
          data: [],
          total: 0,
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
