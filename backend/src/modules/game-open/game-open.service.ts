import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import {
  CreateGameOpenLogDto,
  UpdateGameOpenLogDto,
} from './dto/create-game-open.dto';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameOpenLog } from './schemas/game-open.schema';

@Injectable()
export class GameOpenService {
  constructor(
    private readonly gameOpenLogRepo: GameOpenLogRepository,
    private readonly rewardProgressService: RewardProgressService,
    private readonly redisService: RedisService,
  ) {}

  /** Loads one game-open log by id with Redis cache. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameOpenLog> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameOpenData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<GameOpenLog> = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findLog = await this.gameOpenLogRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameOpenData:${id}`, findLog);
      }

      return {
        data: findLog,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists open logs for a user, optionally bounded by UTC date range. */
  async findByUserId(
    user_id: string,
    min?: Date,
    max?: Date,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameOpenLog>[] }> {
    try {
      const findLogs = await this.gameOpenLogRepo.findByUserId(
        user_id,
        min,
        max,
        projection,
      );

      return {
        data: findLogs,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Records daily app open: updates today's row or inserts the first open of the day. */
  async create(createGameOpenLogDto: CreateGameOpenLogDto) {
    try {
      const Today_Start = new Date(createGameOpenLogDto.lastOpenedAt);
      Today_Start.setUTCHours(0, 0, 0, 0);

      const Today_End = new Date(createGameOpenLogDto.lastOpenedAt);
      Today_End.setUTCHours(23, 59, 59, 999);

      const findConfig = await this.gameOpenLogRepo.findByUserId(
        createGameOpenLogDto.user_id,
        Today_Start,
        Today_End,
      );

      // console.log('findConfig: ', findConfig);

      if (findConfig && findConfig.length > 0) {
        // update existing log
        const updated = await this.updateById(String(findConfig[0]._id), {
          lastOpenedAt: createGameOpenLogDto.lastOpenedAt,
        });

        // console.log('updated: ', updated);
      } else {
        // User first time opened the game today
        await this.gameOpenLogRepo.create({
          userId: createGameOpenLogDto.user_id,
          lastOpenedAt: createGameOpenLogDto.lastOpenedAt,
        });
      }

      return {
        message: 'Game log created created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Patches a log entry and clears its Redis cache. */
  async updateById(id: string, updateGameOpenLogDto: UpdateGameOpenLogDto) {
    try {
      await this.gameOpenLogRepo.update(id, updateGameOpenLogDto);

      //remove data from redis
      await this.redisService.del(`gameOpenData:${id}`);

      return {
        status: true,
        message: 'Game open log updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes a log document and drops cached copy. */
  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);

      await this.gameOpenLogRepo.delete(id);

      //remove data from redis
      await this.redisService.del(`gameOpenData:${id}`);

      return {
        message: 'Game Log deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes all open logs for account cleanup. */
  async deleteByUserId(user_id: string) {
    try {
      await this.gameOpenLogRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
