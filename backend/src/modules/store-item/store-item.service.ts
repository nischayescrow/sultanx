import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { ItemService } from '../item/item.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { StoreItemRepository } from './repositories/store-item.repository';
import { StoreItemDocType } from './types/store-item.type';

@Injectable()
export class StoreItemService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly storeItemRepo: StoreItemRepository,
    private readonly itemService: ItemService,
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
        const data: StoreItemDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.storeItemRepo.findById(id);

      const data: StoreItemDocType = {
        id: findDoc.id,
        asset_type: findDoc.asset_type,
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
}
