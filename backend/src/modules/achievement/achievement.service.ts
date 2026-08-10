import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { Achievement, AchievementDocument } from './schemas/achievement.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AchievementDocWithAssetType } from './types/achievement.type';

@Injectable()
export class AchievementService implements OnModuleInit {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit() {
    try {
      // Load all achievements with asset data into redis for 4 hr
      const data = await this.findAll();
      await Promise.all(
        data.data.map(async (doc) =>
          Promise.all([
            this.findByIdWithAssetData(doc._id.toString(), Language.ENGLISH),
            this.findByIdWithAssetData(doc._id.toString(), Language.ARABIC),
          ]),
        ),
      );
    } catch (error) {
      console.log(error);
      // process.exit(1);
    }
  }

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

  async findByIdWithAssetData(
    id: string,
    lang: Language,
  ): Promise<AchievementDocWithAssetType> {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `achievement:withAssetData:${id}:lang:${lang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocWithAssetType = JSON.parse(getDataFromRedis);

        return data;
      }

      const findDoc = await this.achievementRepo.findByIdWithAssetData(
        id,
        lang,
      );

      //Store data in redis for 4 hr
      await this.redisService.set(
        `achievement:withAssetData:${id}:lang:${lang}`,
        findDoc,
      );

      return findDoc;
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

      const findDocs = await this.achievementRepo.findAll(projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`achievement:all`, findDocs);
      }

      return { data: findDocs };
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
