import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import { CreateGameOpenLogDto } from './dto/create-game-open.dto';
import { UpdateGameOpenLogDto } from './dto/update-game-open.dto';
import { isObjectIdOrHexString, Types } from 'mongoose';
import { GameOpenLogDocument } from './schemas/game-open.schema';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { GameOpenDataType } from './types/game-open.type';
import { RewardProgressService } from '../daily-reward/reward-progress.service';

@Injectable()
export class GameOpenService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly gameOpenLogRepo: GameOpenLogRepository,
    private readonly rewardProgressService: RewardProgressService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid log id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`gameOpenData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findLog = await this.gameOpenLogRepo.findById(id);

      // console.log('findById', findLog);

      if (!findLog) {
        throw new NotFoundException('Game open log do not found!');
      }

      const data: GameOpenDataType = {
        id: findLog.id,
        user_id: String(findLog.user_id),
        lastOpenedAt: findLog.lastOpenedAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `gameOpenData:${id}`,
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

  async findByUserId(user_id: string, min?: Date, max?: Date) {
    try {
      const findLogs = await this.gameOpenLogRepo.findByUserId(
        user_id,
        min,
        max,
      );

      let data: GameOpenDataType[] = [];

      if (!findLogs || findLogs.length <= 0) {
        return {
          data: [],
        };
      } else {
        data = findLogs.map((log) => ({
          id: log.id,
          user_id: String(log.user_id),
          lastOpenedAt: log.lastOpenedAt,
        }));

        return {
          data,
        };
      }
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
        const updated = await this.updateById(findConfig[0].id, {
          lastOpenedAt: createGameOpenLogDto.lastOpenedAt,
        });

        // console.log('updated: ', updated);
      } else {
        // User first time opened the game today
        await this.gameOpenLogRepo.create({
          user_id: createGameOpenLogDto.user_id,
          lastOpenedAt: createGameOpenLogDto.lastOpenedAt,
        });

        // //Update user reward progress
        // const userRewardProgress =
        //   await this.rewardProgressService.findByUserId(
        //     createGameOpenLogDto.user_id,
        //   );

        // // update user reward progress
        // const updatedProgress = await this.rewardProgressService.updateById(
        //   createGameOpenLogDto.user_id,
        //   {
        //     currentDay:
        //       userRewardProgress.data.currentDay < 7
        //         ? userRewardProgress.data.currentDay + 1
        //         : 1,
        //     streak: userRewardProgress.data.streak + 1,
        //   },
        // );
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
      const findConfig = await this.findById(id);

      if (!findConfig) {
        throw new NotFoundException('Game open log do not found!');
      }

      await this.gameOpenLogRepo.update(id, updateGameOpenLogDto);

      //remove data from redis
      await this.redis.del(`gameOpenData:${id}`);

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
      await this.redis.del(`gameOpenData:${id}`);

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
      const docs = await this.findByUserId(user_id);

      await Promise.all(
        docs.data.map(async (doc) => {
          await this.deleteById(doc.id);
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
