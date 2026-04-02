import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LeaderboardService } from 'src/modules/leaderboard/leaderboard.service';
import { LeaderboardPeriod } from 'src/modules/leaderboard/schemas/leaderboard.schema';

@Injectable()
export class LeaderBoardTaskService {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  // @Cron('*/5 * * * * *', { timeZone: 'Asia/Riyadh' })
  // async test() {
  //   console.log('Cron job running!!');
  // }

  @Cron('0 0 * * *', { timeZone: 'Asia/Riyadh' })
  async resetAllUserDailyLeaderBoard() {
    console.log('All user Daily leaderboard reseted!!');
    await this.leaderboardService.resetAllLeaderboards(LeaderboardPeriod.DAILY);
  }

  @Cron('0 0 * * 1', { timeZone: 'Asia/Riyadh' })
  async resetAllUserWeeklyLeaderBoard() {
    console.log('All user Weekly leaderboard reseted!!');

    await this.leaderboardService.resetAllLeaderboards(
      LeaderboardPeriod.WEEKLY,
    );
  }

  @Cron('0 0 1 * *', { timeZone: 'Asia/Riyadh' })
  // @Cron('*/10 * * * * *', { timeZone: 'Asia/Riyadh' })
  async resetAllUserMonthlyLeaderBoard() {
    console.log('All user Monthly leaderboard reseted!!');

    await this.leaderboardService.resetAllLeaderboards(
      LeaderboardPeriod.MONTHLY,
    );
  }
}
