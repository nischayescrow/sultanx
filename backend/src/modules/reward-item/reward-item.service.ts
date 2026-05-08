import { BadRequestException, Injectable } from '@nestjs/common';
import { RewardItemRepository } from './repositories/reward-item.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from './dto/reward-item.dto';

@Injectable()
export class RewardItemService {
  constructor(private readonly rewardItemRepo: RewardItemRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.rewardItemRepo.findById(id);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
