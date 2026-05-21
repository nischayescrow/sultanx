import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { RewardRepository } from './repositories/reward.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { CreateRewardDto, UpdateRewardDto } from './dto/reward.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { RewardDocType } from './types/reward.type';
import { RewardItemService } from '../reward-item/reward-item.service';
import { RewardItemDoc } from '../reward-item/types/reward-item.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class RewardService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly rewardRepo: RewardRepository,
    private readonly rewardItemService: RewardItemService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Reward document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`rewardData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: RewardDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.rewardRepo.findById(id);

      const data: RewardDocType = {
        id: findDoc.id,
        reward_type: findDoc.reward_type,
        item_id: findDoc.item_id,
        currency_name: findDoc.currency?.name,
        currency_type: findDoc.currency?.type,
        image_no: findDoc.image_no,
        quantity: findDoc.quantity,
        isConsumable: findDoc.isConsumable,
        isTradable: findDoc.isTradable,
        expiresAt: findDoc.expiresAt,
        isActive: findDoc.isActive,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `rewardData:${id}`,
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
      const findRewards = await this.rewardRepo.search(text, limit, page);

      console.log('findRewards: ', findRewards);

      const data: RewardDocType[] = await Promise.all(
        findRewards.data.map(async (doc) => {
          let findItem: { data: RewardItemDoc } | null = null;

          if (doc.item_id) {
            findItem = await this.rewardItemService.findById(
              String(doc.item_id),
            );
          }

          return {
            id: doc.id,
            reward_type: doc.reward_type,
            item_id: doc.item_id,
            item_name:
              findItem && findItem.data ? findItem.data.name : undefined,
            item_type:
              findItem && findItem.data ? findItem.data.type : undefined,
            currency_name: doc.currency?.name,
            currency_type: doc.currency?.type,
            image_no: doc.image_no,
            quantity: doc.quantity,
            isConsumable: doc.isConsumable,
            isTradable: doc.isTradable,
            expiresAt: doc.expiresAt,
            isActive: doc.isActive,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };
        }),
      );

      return {
        data: data ?? [],
        total: findRewards.total,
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
      const findRewards = await this.rewardRepo.findAll(limit, page);

      const data: RewardDocType[] = await Promise.all(
        findRewards.data.map(async (doc) => {
          let findItem: { data: RewardItemDoc } | null = null;

          if (doc.item_id) {
            findItem = await this.rewardItemService.findById(
              String(doc.item_id),
            );
          }

          return {
            id: doc.id,
            reward_type: doc.reward_type,
            item_id: doc.item_id,
            item_name:
              findItem && findItem.data ? findItem.data.name : undefined,
            item_type:
              findItem && findItem.data ? findItem.data.type : undefined,
            currency_name: doc.currency?.name,
            currency_type: doc.currency?.type,
            image_no: doc.image_no,
            quantity: doc.quantity,
            isConsumable: doc.isConsumable,
            isTradable: doc.isTradable,
            expiresAt: doc.expiresAt,
            isActive: doc.isActive,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };
        }),
      );

      return {
        data: data ?? [],
        total: findRewards.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardDto: CreateRewardDto) {
    try {
      createRewardDto.isActive = true;

      const created = await this.rewardRepo.create(createRewardDto);

      return {
        message: 'Reward created successfully!',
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

  async updateById(id: string, updateRewardDto: UpdateRewardDto) {
    try {
      updateRewardDto = removeUndefined(updateRewardDto);

      if (updateRewardDto.item_id) {
        await this.rewardItemService.findById(updateRewardDto.item_id);
      }

      const updated = await this.rewardRepo.update(id, updateRewardDto);

      //remove data from redis
      await this.redis.del(`rewardData:${id}`);
      await this.deleteRedisPattern('driftgame:dailyRewardData:*');
      await this.deleteRedisPattern('driftgame:getDailyReward:user:*');

      return {
        message: 'Reward created successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      await this.rewardRepo.delete(id);

      //remove data from redis
      await this.redis.del(`rewardData:${id}`);
      await this.deleteRedisPattern('driftgame:dailyRewardData:*');
      await this.deleteRedisPattern('driftgame:getDailyReward:user:*');

      return {
        message: 'Reward deleted successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
