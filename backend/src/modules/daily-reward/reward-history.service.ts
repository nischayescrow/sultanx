import { Injectable, NotFoundException } from '@nestjs/common';
import { RewardHistoryRepository } from './repository/reward-history.repository';
import { RewardHistoryDocument } from './schemas/reward-history.schema';
import {
  CreateRewardHistoryDto,
  UpdateRewardHistoryDto,
} from './dto/create-reward-history.dto';

@Injectable()
export class RewardHistoryService {
  constructor(private readonly rewardHistoryRepo: RewardHistoryRepository) {}

  // <====================== Rewards history ======================>
  async findById(id: string) {
    try {
      const findDoc = await this.rewardHistoryRepo.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Reward history do not found!');
      }

      const data: Partial<RewardHistoryDocument> & { id: string } = {
        id: findDoc.id,
        cycle_id: findDoc.cycle_id,
        user_id: findDoc.user_id,
        date: findDoc.date,
        reward_type: findDoc.reward_type,
        item_id: findDoc.item_id,
        amount: findDoc.amount,
        claimedAt: findDoc.claimedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardHistoryDto: CreateRewardHistoryDto) {
    try {
      await this.rewardHistoryRepo.create(createRewardHistoryDto);

      return {
        message: 'Reward history created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRewardHistoryDto: UpdateRewardHistoryDto) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc || !findDoc.data) {
        throw new NotFoundException('Reward history do not found!');
      }

      const updated = await this.rewardHistoryRepo.update(
        id,
        updateRewardHistoryDto,
      );

      return {
        status: true,
        message: 'Reward history updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Reward history do not found!');
      }

      await this.rewardHistoryRepo.delete(id);

      return {
        message: 'Reward history deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
