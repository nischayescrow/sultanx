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
        let updatedTime = new Date(createGameOpenLogDto.lastOpenedAt);
        updatedTime.setUTCHours(0, 0, 0, 0);

        const updated = await this.updateById(String(findConfig[0]._id), {
          lastOpenedAt: updatedTime,
        });

        // console.log('updated: ', updated);
      } else {
        // User first time opened the game today
        let updatedTime = new Date(createGameOpenLogDto.lastOpenedAt);
        updatedTime.setUTCHours(0, 0, 0, 0);

        await this.gameOpenLogRepo.create({
          userId: createGameOpenLogDto.user_id,
          lastOpenedAt: updatedTime,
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

  async deleteByUserId(user_id: string) {
    try {
      const docs = await this.gameOpenLogRepo.findByUserId(
        user_id,
        undefined,
        undefined,
        { _id: 1 },
      );

      if (!docs || docs.length < 1) {
        return { status: true };
      }

      await Promise.all(
        docs.map(async (doc) => {
          await this.deleteById(String(doc._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
