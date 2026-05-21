import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { RewardRepository } from './repositories/reward.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { CreateRewardDto, UpdateRewardDto } from './dto/reward.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { RewardDocType } from './types/reward.type';
import { RewardItem } from '../reward-item/schemas/reward-item.schema';
import { RewardItemService } from '../reward-item/reward-item.service';
import { Reward, RewardType } from './schemas/reward.schema';
import { RewardItemDoc } from '../reward-item/types/reward-item.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class RewardService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly rewardRepo: RewardRepository,
    private readonly rewardItemService: RewardItemService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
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

  async getRewardAndItem(reward_id: string): Promise<{
    reward: RewardDocType;
    item?: RewardItemDoc;
  }> {
    try {
      const findReward = await this.findById(reward_id);

      if (findReward.data.reward_type === RewardType.ITEM) {
        const findItem = await this.rewardItemService.findById(
          String(findReward.data.item_id),
        );

        return {
          reward: findReward.data,
          item: findItem.data,
        };
      }

      return {
        reward: findReward.data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
