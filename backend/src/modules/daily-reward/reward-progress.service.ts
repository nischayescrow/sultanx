import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { RewardProgressRepository } from './repository/reward-progress.repository copy';
import { RewardProgressDocument } from './schemas/reward-progress.schema copy';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from './dto/create-reward-progress.dto';

@Injectable()
export class RewardProgressService {
  constructor(private readonly rewardProgressRepo: RewardProgressRepository) {}

  // <====================== Rewards progress ======================>
  async findById(id: string) {
    try {
      const findDoc = await this.rewardProgressRepo.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const data: Partial<RewardProgressDocument> & { id: string } = {
        id: findDoc.id,
        user_id: findDoc.user_id,
        cycle_id: findDoc.cycle_id,
        claimState: findDoc.claimState,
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

  async create(createRewardProgressDto: CreateRewardProgressDto) {
    try {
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

      if (!updated) {
        throw new InternalServerErrorException('Error occurred while updaing!');
      }

      return {
        status: true,
        message: 'Reward progress document updated successfully',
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
}
