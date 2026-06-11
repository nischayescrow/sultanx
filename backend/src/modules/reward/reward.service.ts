import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { RewardRepository } from './repositories/reward.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  GetRewardItemFullDocType,
  GetRewardItemResType,
  RewardDocType,
  RewardResDocType,
} from './types/reward.type';
import { ItemService } from '../item/item.service';
import { RewardType } from './schemas/reward.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class RewardService {
  constructor(
    private readonly rewardRepo: RewardRepository,
    private readonly itemService: ItemService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string, lang: Language) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `rewardData:${id}:lang:${lang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: RewardResDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.rewardRepo.findById(id);

      const data: RewardResDocType = {
        id: findDoc.id,
        reward_type: findDoc.reward_type,
        image_no: findDoc.image_no,
        quantity: findDoc.quantity,
        isConsumable: findDoc.isConsumable,
        isTradable: findDoc.isTradable,
        expiresAt: findDoc.expiresAt,
        isActive: findDoc.isActive,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      if (findDoc.reward_type === RewardType.ITEM) {
        data.item_id = String(findDoc.item_id);
      } else if (
        findDoc.reward_type === RewardType.CURRENCY &&
        findDoc.currency
      ) {
        data.currency_name = await this.localService.translate(
          findDoc.currency.name,
          lang,
        );
        data.currency_type = findDoc.currency.type;
      }

      //Store data in redis for 4 hr
      await this.redisService.set(`rewardData:${id}:lang:${lang}`, data);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getRewardAndItem(
    reward_id: string,
    lang: Language,
  ): Promise<GetRewardItemResType> {
    try {
      const findReward = await this.findById(reward_id, lang);

      if (findReward.data.reward_type === RewardType.ITEM) {
        const findItem = await this.itemService.findById(
          String(findReward.data.item_id),
          lang,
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

  async getRewardAndItemFullDoc(
    reward_id: string,
  ): Promise<GetRewardItemFullDocType> {
    try {
      const findReward = await this.rewardRepo.findById(reward_id);

      if (findReward.reward_type === RewardType.ITEM) {
        const findItem = await this.itemService.findByIdFullDoc(
          String(findReward.item_id),
        );

        return {
          reward: findReward,
          item: findItem,
        };
      }

      return {
        reward: findReward,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
