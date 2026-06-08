import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { RewardRepository } from './repositories/reward.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { CreateRewardDto, UpdateRewardDto } from './dto/reward.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  RewardDocPayload,
  RewardDocType,
  RewardFullDocType,
} from './types/reward.type';
import { ItemService } from '../item/item.service';
import { ItemFullDoc } from '../item/types/item.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class RewardService {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
    private readonly rewardRepo: RewardRepository,
    private readonly itemService: ItemService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Reward document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(`rewardData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: RewardFullDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.rewardRepo.findById(id);

      const data: RewardFullDocType = {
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
      await this.redisService.set(`rewardData:${id}`, data);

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
          let findItem: { data: ItemFullDoc } | null = null;

          if (doc.item_id) {
            findItem = await this.itemService.findById(String(doc.item_id));
          }

          return {
            id: doc.id,
            reward_type: doc.reward_type,
            item_id: doc.item_id,
            item_name:
              findItem && findItem.data ? findItem.data.name.en : undefined,
            item_type:
              findItem && findItem.data ? findItem.data.type : undefined,
            currency_name: doc.currency?.name.en,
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
          let findItem: { data: ItemFullDoc } | null = null;

          if (doc.item_id) {
            findItem = await this.itemService.findById(String(doc.item_id));
          }

          return {
            id: doc.id,
            reward_type: doc.reward_type,
            item_id: doc.item_id,
            item_name:
              findItem && findItem.data && findItem.data?.name
                ? findItem.data?.name?.en
                : undefined,
            item_type:
              findItem && findItem.data ? findItem.data.type : undefined,
            currency_name:
              doc.currency && doc.currency.name
                ? doc.currency.name.en
                : undefined,
            currency_type:
              doc.currency && doc.currency.type ? doc.currency.type : undefined,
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
      const payload: RewardDocPayload = {
        reward_type: createRewardDto.reward_type,
        image_no: createRewardDto.image_no,
        quantity: createRewardDto.quantity,
        isConsumable: createRewardDto.isConsumable ?? false,
        isTradable: createRewardDto.isTradable ?? false,
        expiresAt: createRewardDto.expiresAt ?? null,
        isActive: createRewardDto.isActive ?? false,
      };

      if (createRewardDto.item_id) {
        payload.item_id = createRewardDto.item_id;
      }

      if (createRewardDto.currency) {
        payload.currency = {
          name: {
            en: createRewardDto.currency.name,
            ar: await this.localService.translateText(
              createRewardDto.currency.name,
              Language.ARABIC,
            ),
          },
          type: createRewardDto.currency.type,
        };
      }

      console.log('payload: ', payload);

      const created = await this.rewardRepo.create(payload);

      return {
        message: 'Reward created successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRewardDto: UpdateRewardDto) {
    try {
      // updateRewardDto = removeUndefined(updateRewardDto);

      let payload: Partial<RewardDocPayload> = {};

      if (updateRewardDto.item_id) {
        await this.itemService.findById(updateRewardDto.item_id);
        payload.item_id = updateRewardDto.item_id;
      }

      if (updateRewardDto.currency) {
        payload.currency = {
          name: {
            en: updateRewardDto.currency.name,
            ar: await this.localService.translateText(
              updateRewardDto.currency.name,
              Language.ARABIC,
            ),
          },
          type: updateRewardDto.currency.type,
        };
      }

      const { item_id, currency, ...rest } = updateRewardDto;

      payload = { ...payload, ...rest };

      const updated = await this.rewardRepo.update(id, payload);

      //remove data from redis
      await this.redisService.del(`rewardData:${id}`);
      await this.redisService.delPattern('dailyRewardData:*');
      await this.redisService.delPattern('getDailyReward:user:*');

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
      await this.redisService.delPattern('dailyRewardData:*');
      await this.redisService.delPattern('getDailyReward:user:*');

      return {
        message: 'Reward deleted successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
