import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { AssetDataResDoc } from './types/assetData.type';
import { RedisService } from '../redis/redis.service';
import { localizeFields } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AssetDataRepository } from './repositories/assetData.repository';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { AssetData, AssetType } from './schemas/assetData.schema';

@Injectable()
export class AssetDataService {
  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<{ data: AssetDataResDoc }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `assetData:${id}:lang:${lang}`,
        );

        if (getDataFromRedis) {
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
        await this.redisService.set(`assetData:${id}:lang:${lang}`, data);
      }

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByTypeAndId(
    assetType: AssetType,
    assetId: number,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<AssetDataResDoc> {
    try {
      const findDoc = await this.assetDataRepo.findByTypeAndId(
        assetType,
        assetId,
        projection,
      );

      const data: AssetDataResDoc = localizeFields(
        findDoc,
        ['assetName', 'description'],
        lang,
      );

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdFullDoc(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(`assetData:${id}`);

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<AssetData> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findDoc = await this.assetDataRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`assetData:${id}`, findDoc);
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
