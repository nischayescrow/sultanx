import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LeaderboardService } from '@/modules/leaderboard/leaderboard.service';
import { LeaderboardPeriod } from '@/modules/leaderboard/schemas/leaderboard.schema';

@Injectable()
export class LeaderBoardTaskService {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  /** Daily reset at 00:00 Asia/Riyadh — zeroes dailyRankXp on all boards. */
  @Cron('0 0 * * *', { timeZone: 'Asia/Riyadh' })
  async resetAllUserDailyLeaderBoard() {
    console.log('All user Daily leaderboard reseted!!');
    await this.leaderboardService.resetAllLeaderboards(LeaderboardPeriod.TODAY);
  }

  /** Weekly reset Monday 00:00 Asia/Riyadh — zeroes weeklyRankXp on all boards. */
  @Cron('0 0 * * 1', { timeZone: 'Asia/Riyadh' })
  async resetAllUserWeeklyLeaderBoard() {
    console.log('All user Weekly leaderboard reseted!!');
    await this.leaderboardService.resetAllLeaderboards(
      LeaderboardPeriod.WEEKLY,
    );
  }
}
