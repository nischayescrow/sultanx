import {
  BadGatewayException,
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { RewardHistoryService } from './reward-history.service';
import { RewardProgressService } from './reward-progress.service';
import { UserService } from '../user/user.service';
import { RewardTypes } from './schemas/daily-reward.schema';
import { RewardProgressDocument } from './schemas/reward-progress.schema';

@Injectable()
export class RewardService {
  constructor(
    private readonly dailyRewardService: DailyRewardService,
    private readonly rewardHistoryService: RewardHistoryService,
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async getDailyReward() {
    const dailyRewards = await this.dailyRewardService.getActiveCycle();

    return {
      data: dailyRewards.data.rewards,
    };
  }

  async getUserRewardProgress(user_id: string) {
    const Today_Start = new Date(Date.now());
    Today_Start.setUTCHours(0, 0, 0, 0);
    const userProgress = await this.rewardProgressService.findByUserId(
      user_id,
      true,
    );
    const lastClaimedAt = userProgress.data.lastClaimedAt
      ? new Date(userProgress.data.lastClaimedAt)
      : new Date(Date.now());
    lastClaimedAt.setUTCHours(0, 0, 0, 0);
    const lastUpdatedAt = userProgress.data.updatedAt as Date;
    const isMoreThen7Days: boolean =
      Today_Start.getTime() - lastClaimedAt.getTime() >=
      7 * 24 * 60 * 60 * 1000;
    let updatedProgress: RewardProgressDocument | null = null;

    console.log('isMoreThen7Days: ', isMoreThen7Days);

    // Reset daily reward
    if (lastUpdatedAt < Today_Start) {
      const activeRewardCycle = await this.dailyRewardService.getActiveCycle();

      // update user reward progress
      if (isMoreThen7Days) {
        updatedProgress = await this.rewardProgressService.updateById(
          userProgress.data.id,
          {
            cycle_id: activeRewardCycle.data.id,
            currentDay: 1,
            streak: 0,
            claimedToday: false,
          },
        );
      } else {
        updatedProgress = await this.rewardProgressService.updateById(
          userProgress.data.id,
          {
            cycle_id:
              userProgress.data.currentDay >= 7
                ? activeRewardCycle.data.id
                : userProgress.data.cycle_id,
            currentDay:
              userProgress.data.currentDay < 7
                ? userProgress.data.currentDay + 1
                : 1,
            streak: userProgress.data.streak + 1,
            claimedToday: false,
          },
        );
      }
    }

    return {
      data: updatedProgress
        ? {
            currentDay: updatedProgress.currentDay,
            claimedToday: updatedProgress.claimedToday,
          }
        : {
            currentDay: userProgress.data.currentDay,
            claimedToday: userProgress.data.claimedToday,
          },
    };
  }

  async claimReward(user_id: string) {
    const userProgress = await this.rewardProgressService.findByUserId(user_id);
    const getRewardData = await this.dailyRewardService.findByDay(
      userProgress.data.cycle_id,
      userProgress.data.currentDay as number,
    );

    if (userProgress.data.claimedToday) {
      throw new BadRequestException('User already claimed reward today!');
    }

    // create reward history transaction
    await this.rewardHistoryService.create({
      user_id,
      cycle_id: userProgress.data.cycle_id,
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
        lastClaimedAt: new Date(Date.now()),
        claimedToday: true,
      },
    );

    // update user profile
    const getUser = await this.userService.findById(user_id);

    if (!getUser || !getUser.data) {
      throw new BadRequestException('User do not found!');
    }

    if (getRewardData.data.reward_type === RewardTypes.COINS) {
      await this.userService.updateById(user_id, {
        totalCoins: (getUser.data.totalCoins ?? 0) + getRewardData.data.amount,
      });
    } else if (getRewardData.data.reward_type === RewardTypes.XP) {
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

  async seed() {
    const findAllUsers = await this.userService.findAll();

    if (findAllUsers && findAllUsers.data && findAllUsers.data.length > 0) {
      const activeRewardCycle = await this.dailyRewardService.getActiveCycle();

      findAllUsers.data.map(async (usr) => {
        await this.rewardProgressService.create({
          user_id: usr.id,
          cycle_id: activeRewardCycle.data.id,
        });
      });
    }

    return {
      seeding: 'Done',
    };
  }
}
