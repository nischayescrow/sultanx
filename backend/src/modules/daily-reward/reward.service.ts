import {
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
import { WeekDay } from '@/utils/Constants';
import { GetRiyadhDate } from '@/utils/helperFunctions';

@Injectable()
export class RewardService {
  constructor(
    private readonly dailyRewardService: DailyRewardService,
    private readonly rewardHistoryService: RewardHistoryService,
    private readonly rewardProgressService: RewardProgressService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async getUserRewardProgress(user_id: string) {
    const Today_Start = new Date(Date.now());
    Today_Start.setHours(0, 0, 0, 0);

    const userProgress = await this.rewardProgressService.findByUserId(
      user_id,
      true,
    );

    return {
      data: userProgress.data,
    };
  }

  async getDailyReward(user_id: string) {
    let TODAY = new Date(Date.now());
    TODAY.setUTCHours(0, 0, 0, 0);

    console.log('TODAY: ', TODAY);

    const dailyRewards = await this.dailyRewardService.getActiveCycle();

    const dailyProgress = await this.getUserRewardProgress(user_id);

    const data = dailyRewards.data.rewards.map((rw, inx) => {
      console.log('rw.date: ', rw.date);
      const rewardDate = rw.date;
      rewardDate.setUTCHours(0, 0, 0, 0);

      console.log('rewardDate: ', rewardDate);

      return {
        day: inx + 1,
        dayTitle: WeekDay[rewardDate.getDay()],
        reward_type: rw.reward_type,
        item_id: rw.item_id,
        amount: rw.amount,
        isClaimed: dailyProgress.data.claimState[`day${inx + 1}`],
        isCurrentDay: TODAY.getTime() === rewardDate.getTime(),
      };
    });

    return {
      data,
    };
  }

  async claimReward(user_id: string) {
    const userProgress = await this.rewardProgressService.findByUserId(user_id);

    console.log('userProgress: ', userProgress.data);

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
      date: getRewardData.data.date,
      reward_type: getRewardData.data.reward_type,
      item_id: getRewardData.data.item_id,
      amount: getRewardData.data.amount,
      claimedAt: new Date(Date.now()),
    });

    userProgress.data.claimState[`day${userProgress.data.currentDay}`] = true;

    // update user reward progress
    await this.rewardProgressService.updateById(userProgress.data.id, {
      lastClaimedAt: new Date(Date.now()),
      claimedToday: true,
      claimState: userProgress.data.claimState,
    });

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

    return { message: 'Reward claimed successfully!' };
  }

  async seedReward() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.rewardProgressService.create({ user_id: usr.id });
      }),
    );

    return { ok: true };
  }
}
