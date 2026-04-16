import { Injectable, NotFoundException } from '@nestjs/common';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from './dto/create-reward-progress.dto';
import { RewardProgressDoc } from './types/daily-reward.type';
import { DailyRewardService } from './daily-reward.service';

@Injectable()
export class RewardProgressService {
  constructor(
    private readonly rewardProgressRepo: RewardProgressRepository,
    private readonly dailyRewardService: DailyRewardService,
  ) {}

  // <====================== Rewards progress ======================>
  async findById(id: string) {
    try {
      const findDoc = await this.rewardProgressRepo.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const data: RewardProgressDoc = {
        id: findDoc.id,
        user_id: String(findDoc.user_id),
        cycle_id: String(findDoc.cycle_id),
        currentDay: findDoc.currentDay,
        lastClaimedAt: findDoc.lastClaimedAt,
        streak: findDoc.streak,
        claimedToday: findDoc.claimedToday,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string, timestamps: boolean = false) {
    try {
      const findDoc = await this.rewardProgressRepo.findByUserId(user_id);

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const data: RewardProgressDoc = {
        id: findDoc.id,
        user_id: String(findDoc.user_id),
        cycle_id: String(findDoc.cycle_id),
        currentDay: findDoc.currentDay,
        lastClaimedAt: findDoc.lastClaimedAt,
        streak: findDoc.streak,
        claimedToday: findDoc.claimedToday,
      };

      return {
        data: timestamps
          ? {
              ...data,
              createdAt: findDoc.createdAt,
              updatedAt: findDoc.updatedAt,
            }
          : data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardProgressDto: CreateRewardProgressDto) {
    try {
      if (!createRewardProgressDto.cycle_id) {
        const activeCycle = await this.dailyRewardService.getActiveCycle();

        createRewardProgressDto.cycle_id = activeCycle.data.id;
      }

      await this.rewardProgressRepo.create(createRewardProgressDto);

      return {
        message: 'Reward progress document created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateRewardProgressDto: UpdateRewardProgressDto,
  ) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc || !findDoc.data) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const updated = await this.rewardProgressRepo.update(
        id,
        updateRewardProgressDto,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      await this.rewardProgressRepo.delete(id);

      return {
        message: 'Reward progress document deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async resetAllUserDailyReward() {
    try {
      await this.rewardProgressRepo.resetAllUserDailyReward();
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
