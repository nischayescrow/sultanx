import { BadRequestException, Injectable } from '@nestjs/common';
import { RewardRepository } from './repositories/reward.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { CreateRewardDto, UpdateRewardDto } from './dto/reward.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { RewardDocType } from './types/reward.type';

@Injectable()
export class RewardService {
  constructor(private readonly rewardRepo: RewardRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.rewardRepo.findById(id);

      const data: RewardDocType = {
        id: findDoc.id,
        reward_type: findDoc.reward_type,
        item_id: findDoc.item_id,
        currency_name: findDoc.currency?.name,
        currency_type: findDoc.currency?.type,
        quantity: findDoc.quantity,
        isConsumable: findDoc.isConsumable,
        isTradable: findDoc.isTradable,
        expiresAt: findDoc.expiresAt,
        isActive: findDoc.isActive,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
