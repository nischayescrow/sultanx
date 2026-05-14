import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { RewardItemRepository } from './repositories/reward-item.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { RewardItemDoc } from './types/reward-item.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class RewardItemService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly rewardItemRepo: RewardItemRepository,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid reward item id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`rewardItemData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: RewardItemDoc = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.rewardItemRepo.findById(id);

      const data: RewardItemDoc = {
        id: findDoc.id,
        name: findDoc.name,
        type: findDoc.type,
        rarity: findDoc.rarity,
        description: findDoc.description,
        isActive: findDoc.isActive,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `rewardItemData:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
