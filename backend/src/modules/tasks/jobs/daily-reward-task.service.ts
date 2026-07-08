import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RewardProgressService } from '@/modules/daily-reward/reward-progress.service';

@Injectable()
export class DailyRewardTaskService {
  constructor(private readonly rewardProgressService: RewardProgressService) {}

  @Cron('0 0 * * *', { timeZone: 'Asia/Riyadh' })
  async updateUserDailyRewardProgress() {
    console.log(
      '<============== User Daily reward progress update! ==============>',
    );
    await this.rewardProgressService.resetAllUserDailyReward();
  }
}
