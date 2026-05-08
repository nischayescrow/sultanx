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

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardDto: CreateRewardDto) {
    try {
      const created = await this.rewardRepo.create(createRewardDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRewardDto: UpdateRewardDto) {
    try {
      await this.findById(id);

      updateRewardDto = removeUndefined(updateRewardDto);

      const updated = await this.rewardRepo.update(id, updateRewardDto);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.rewardRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
