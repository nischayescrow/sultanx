import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ItemRepository } from './repositories/item.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { removeUndefined } from '@/utils/helperFunctions';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { ItemDoc, ItemFullDoc, ItemPayload } from './types/item.type';
import { CreateItemDto, UpdateItemDto } from './dto/item.dto';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class ItemService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly itemRepo: ItemRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid item id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(`itemData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: ItemFullDoc = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.itemRepo.findById(id);

      const data: ItemFullDoc = {
        id: findDoc.id,
        name: findDoc.name,
        type: findDoc.type,
        rarity: findDoc.rarity,
        description: findDoc.description,
        isActive: findDoc.isActive,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`itemData:${id}`, data);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findRewarditems = await this.itemRepo.search(text, limit, page);

      const data: ItemDoc[] = findRewarditems.data.map((doc) => ({
        id: doc.id,
        name: doc.name.en,
        type: doc.type,
        rarity: doc.rarity,
        description: doc.description.en,
        isActive: doc.isActive,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));

      return {
        data: data ?? [],
        total: findRewarditems.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findRewarditems = await this.itemRepo.findAll(limit, page);

      const data: ItemDoc[] = findRewarditems.data.map((doc) => ({
        id: doc.id,
        name: doc.name.en,
        type: doc.type,
        rarity: doc.rarity,
        description: doc.description.en,
        isActive: doc.isActive,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));

      return {
        data: data ?? [],
        total: findRewarditems.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createItemDto: CreateItemDto) {
    try {
      const payload: ItemPayload = {
        name: {
          en: createItemDto.name,
          ar: await this.localService.translateText(
            createItemDto.name,
            Language.ARABIC,
          ),
        },
        type: createItemDto.type,
        rarity: createItemDto.rarity,
        isActive: createItemDto.isActive ?? false,
      };

      if (createItemDto.description) {
        payload.description = {
          en: createItemDto.description,
          ar: await this.localService.translateText(
            createItemDto.description,
            Language.ARABIC,
          ),
        };
      }

      const created = await this.itemRepo.create(payload);

      return {
        message: 'Item Created successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteRedisPattern(pattern: string): Promise<void> {
    const prefix = 'driftgame:';

    const stream = this.redis.scanStream({
      match: pattern,
      count: 100,
    });

    for await (const keys of stream) {
      if (!keys.length) continue;

      const cleanKeys = keys.map((key: string) =>
        key.startsWith(prefix) ? key.slice(prefix.length) : key,
      );

      await this.redis.unlink(...cleanKeys);
    }
  }

  async updateById(id: string, updateItemDto: UpdateItemDto) {
    try {
      await this.findById(id);

      const payload: Partial<ItemPayload> = {};

      if (updateItemDto.name) {
        const findItem = await this.itemRepo.findByName(updateItemDto.name);

        if (findItem && findItem.id !== findItem.id) {
          throw new BadRequestException('Item with give name already exist!');
        }

        payload.name = {
          en: updateItemDto.name,
          ar: await this.localService.translateText(
            updateItemDto.name,
            Language.ARABIC,
          ),
        };
      }

      if (updateItemDto.description) {
        payload.description = {
          en: updateItemDto.description,
          ar: await this.localService.translateText(
            updateItemDto.description,
            Language.ARABIC,
          ),
        };
      }

      if (updateItemDto.type) {
        payload.type = updateItemDto.type;
      }

      if (updateItemDto.rarity) {
        payload.rarity = updateItemDto.rarity;
      }

      if (updateItemDto.isActive !== undefined) {
        payload.isActive = updateItemDto.isActive;
      }

      await this.itemRepo.update(id, payload);

      //remove data from redis
      await this.redisService.del(`itemData:${id}`);
      await this.redisService.delPattern('dailyRewardData:*');
      await this.redisService.delPattern('getDailyReward:user:*');

      return {
        message: 'Item updated successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.itemRepo.delete(id);

      //remove data from redis
      await this.redisService.del(`itemData:${id}`);
      await this.redisService.delPattern('dailyRewardData:*');
      await this.redisService.delPattern('getDailyReward:user:*');

      return {
        message: 'Item deleted successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
