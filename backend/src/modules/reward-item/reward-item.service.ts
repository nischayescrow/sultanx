import { BadRequestException, Injectable } from '@nestjs/common';
import { RewardItemRepository } from './repositories/reward-item.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from './dto/reward-item.dto';
import { RewardItemDoc } from './types/reward-item.type';

@Injectable()
export class RewardItemService {
  constructor(private readonly rewardItemRepo: RewardItemRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid reward item id!');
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

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
