import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { ItemRepository } from './repositories/item.repository';
import { ItemDoc, ItemResDoc } from './types/item.type';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class ItemService {
  constructor(
    private readonly itemRepo: ItemRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string, lang: Language) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid item id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `itemData:${id}:lang${lang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: ItemResDoc = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.itemRepo.findById(id);

      const data: ItemResDoc = {
        id: findDoc.id,
        name: await this.localService.translate(findDoc.name, lang),
        type: findDoc.type,
        rarity: findDoc.rarity,
        description: await this.localService.translate(
          findDoc.description,
          lang,
        ),
        isActive: findDoc.isActive,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`itemData:${id}:lang${lang}`, data);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByIdFullDoc(id: string): Promise<ItemDoc> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid item id!');
      }

      const findDoc = await this.itemRepo.findById(id);

      const data: ItemDoc = {
        id: findDoc.id,
        name: findDoc.name,
        type: findDoc.type,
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
