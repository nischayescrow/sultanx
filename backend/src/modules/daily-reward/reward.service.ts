import {
  BadGatewayException,
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { RewardHistoryService } from './reward-history.service';
import { RewardProgressService } from './reward-progress.service';
import { UserService } from '../user/user.service';

@Injectable()
export class RewardService {
  constructor(
    private readonly dailyRewardService: DailyRewardService,
    private readonly rewardHistoryService: RewardHistoryService,
    private readonly rewardProgressService: RewardProgressService,
    private readonly userService: UserService,
  ) {}

  async getDailyReward() {
    const dailyRewards = await this.dailyRewardService.findAll(10, 0, true);

    return {
      data: dailyRewards.data,
    };
  }

  async getUserRewardProgress(user_id: string) {
    const userProgress = await this.rewardProgressService.findByUserId(user_id);
    return {
      data: {
        currentDay: userProgress.data.currentDay,
        claimedToday: userProgress.data.claimedToday,
      },
    };
  }

  async claimReward(user_id: string) {
    const userProgress = await this.rewardProgressService.findByUserId(user_id);
    const getRewardData = await this.dailyRewardService.findByDay(
      userProgress.data.currentDay as number,
    );

    if (userProgress.data.claimedToday) {
      throw new BadRequestException('User already claimed reward today!');
    }

    // create reward history transaction
    await this.rewardHistoryService.create({
      user_id,
      day: getRewardData.data.day,
      reward_type: getRewardData.data.reward_type,
      amount: getRewardData.data.amount,
      isSpecial: getRewardData.data.isSpecial,
      claimedAt: new Date(Date.now()),
    });

    // update user reward progress
    const updatedProgress = await this.rewardProgressService.updateById(
      userProgress.data.id,
      {
        currentDay:
          userProgress.data.currentDay < 7
            ? userProgress.data.currentDay + 1
            : 1,
        lastClaimedAt: new Date(Date.now()),
        streak: userProgress.data.streak + 1,
        claimedToday: true,
      },
    );

    // update user profile
    const getUser = await this.userService.findById(user_id);

    if (!getUser || !getUser.data) {
      throw new BadRequestException('User do not found!');
    }

    if (getRewardData.data.reward_type === 'coins') {
      await this.userService.updateById(user_id, {
        totalCoins: (getUser.data.totalCoins ?? 0) + getRewardData.data.amount,
      });
    } else if (getRewardData.data.reward_type === 'xp') {
      await this.userService.updateById(user_id, {
        totalXp: (getUser.data.totalXp ?? 0) + getRewardData.data.amount,
      });
    }

    return {
      data: {
        currentDay: updatedProgress.currentDay,
        claimedToday: updatedProgress.claimedToday,
      },
    };
  }
}
