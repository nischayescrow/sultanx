import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { RewardItemRepository } from './repositories/reward-item.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from './dto/reward-item.dto';
import { RewardItemDoc } from './types/reward-item.type';
import { removeUndefined } from '@/utils/helperFunctions';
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

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findRewarditems = await this.rewardItemRepo.search(
        text,
        limit,
        page,
      );

      const data: RewardItemDoc[] = findRewarditems.data.map((doc) => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
        rarity: doc.rarity,
        description: doc.description,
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
      const findRewarditems = await this.rewardItemRepo.findAll(limit, page);

      const data: RewardItemDoc[] = findRewarditems.data.map((doc) => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
        rarity: doc.rarity,
        description: doc.description,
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

  async create(createRewardItemDto: CreateRewardItemDto) {
    try {
      const created = await this.rewardItemRepo.create(createRewardItemDto);

      return {
        message: 'Reward Item Created successfully!',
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

  async updateById(id: string, updateRewardItemDto: UpdateRewardItemDto) {
    try {
      await this.findById(id);

      updateRewardItemDto = removeUndefined(updateRewardItemDto);

      if (updateRewardItemDto.name) {
        const findItem = await this.rewardItemRepo.findByName(
          updateRewardItemDto.name,
        );

        if (findItem && findItem.id !== findItem.id) {
          throw new BadRequestException(
            'Reward Item with give name already exist!',
          );
        }
      }

      const updated = await this.rewardItemRepo.update(id, updateRewardItemDto);

      //remove data from redis
      await this.redis.del(`rewardItemData:${id}`);
      await this.deleteRedisPattern('driftgame:dailyRewardData:*');
      await this.deleteRedisPattern('driftgame:getDailyReward:user:*');

      return {
        message: 'Reward Item updated successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.rewardItemRepo.delete(id);

      //remove data from redis
      await this.redis.del(`rewardItemData:${id}`);
      await this.deleteRedisPattern('driftgame:dailyRewardData:*');
      await this.deleteRedisPattern('driftgame:getDailyReward:user:*');

      return {
        message: 'Reward Item deleted successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
