import { BadRequestException, Injectable } from '@nestjs/common';
import { RewardRepository } from './repositories/reward.repository';
import { isObjectIdOrHexString } from 'mongoose';
import { CreateRewardDto, UpdateRewardDto } from './dto/reward.dto';
import { removeUndefined } from '@/utils/helperFunctions';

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

      // console.log('findDoc: ', findDoc);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
