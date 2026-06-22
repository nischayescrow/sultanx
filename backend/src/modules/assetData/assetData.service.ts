import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { AssetDataDoc, AssetDataResDoc } from './types/assetData.type';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { AssetDataRepository } from './repositories/assetData.repository';

@Injectable()
export class AssetDataService {
  constructor(
    private readonly assetDataRepo: AssetDataRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string, lang: Language) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid asset id!');
      }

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

      const findDoc = await this.assetDataRepo.findById(id);

      const data: AssetDataResDoc = {
        id: findDoc.id,
        assetName: await this.localService.translate(findDoc.assetName, lang),
        assetType: findDoc.assetType,
        assetId: findDoc.assetId,
        rarity: findDoc.rarity,
        description: await this.localService.translate(
          findDoc.description,
          lang,
        ),
        isActive: findDoc.isActive,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`assetData:${id}:lang${lang}`, data);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdFullDoc(id: string): Promise<AssetDataDoc> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid item id!');
      }

      const findDoc = await this.assetDataRepo.findById(id);

      const data: AssetDataDoc = {
        id: findDoc.id,
        assetName: findDoc.assetName,
        assetType: findDoc.assetType,
        assetId: findDoc.assetId,
        rarity: findDoc.rarity,
        description: findDoc.description,
        isActive: findDoc.isActive,
      };

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
