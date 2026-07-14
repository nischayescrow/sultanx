import { BadRequestException, Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { Achievement, AchievementDocument } from './schemas/achievement.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Achievement> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `achievement:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<Achievement> = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findDoc = await this.achievementRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`achievement:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Achievement>[] }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(`achievement:all`);

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<Achievement>[] = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findDoc = await this.achievementRepo.findAll(projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`achievement:all`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  // async findByGameMode(
  //   id: string,
  //   lang: Language = Language.ENGLISH,
  //   projection?: MongoProjection,
  // ): Promise<{ data: MongoEntity<Achievement>[] }> {
  //   try {
  //     if (!projection) {
  //       //Get data from redis if exist
  //       const getDataFromRedis = await this.redisService.get(
  //         `achievement:gamemode:${id}:lang:${lang}`,
  //       );

  //       if (getDataFromRedis) {
  //         // console.log('From redis');
  //         const data: MongoEntity<Achievement>[] = JSON.parse(getDataFromRedis);

  //         return {
  //           data,
  //         };
  //       }
  //     }

  //     const findDoc = await this.achievementRepo.findByGameMode(id);

  //     if (!projection) {
  //       //Store data in redis for 4 hr
  //       await this.redisService.set(
  //         `achievement:gamemode:${id}:lang:${lang}`,
  //         findDoc,
  //       );
  //     }

  //     return { data: findDoc };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }
}
