import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LeaderboardService } from '@/modules/leaderboard/leaderboard.service';
import { LeaderboardPeriod } from '@/modules/leaderboard/schemas/leaderboard.schema';
import { RewardHistoryService } from '@/modules/daily-reward/reward-history.service';
import { RewardProgressService } from '@/modules/daily-reward/reward-progress.service';

@Injectable()
export class DailyRewardTaskService {
  constructor(private readonly rewardProgressService: RewardProgressService) {}

  @Cron('0 0 * * *', { timeZone: 'Asia/Riyadh' })
  async updateUserDailyRewardProgress() {
    console.log('User Daily reward progress updated!!');
    await this.rewardProgressService.resetAllUserDailyReward();
  }
}
