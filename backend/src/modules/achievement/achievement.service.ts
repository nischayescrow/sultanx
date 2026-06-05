import { BadRequestException, Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { AchievementDocument } from './schemas/achievement.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Achievement document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(`achievement:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findById(id);

      //Store data in redis for 4 hr
      await this.redisService.set(`achievement:${findDoc.id}`, findDoc);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(): Promise<{ data: AchievementDocument[] }> {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(`achievement:all`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument[] = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findAll();

      //Store data in redis for 4 hr
      await this.redisService.set(`achievement:all`, findDoc);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByGameMode(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `achievement:gamemode:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findByGameMode(id);

      //Store data in redis for 4 hr
      await this.redisService.set(`achievement:gamemode:${id}`, findDoc);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
