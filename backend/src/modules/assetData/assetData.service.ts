import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { AssetDataResDoc } from './types/assetData.type';
import { RedisService } from '../redis/redis.service';
import { localizeFields } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AssetDataRepository } from './repositories/assetData.repository';
import { MongoProjection } from '@/types/common.type';

@Injectable()
export class AssetDataService {
  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    lang: Language,
    projection?: MongoProjection,
  ): Promise<{ data: AssetDataResDoc }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `assetData:${id}:lang${lang}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: AssetDataResDoc = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findDoc = await this.assetDataRepo.findById(id, projection);

      const data: AssetDataResDoc = localizeFields(
        findDoc,
        ['assetName', 'description'],
        lang,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`assetData:${id}:lang${lang}`, data);
      }

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
