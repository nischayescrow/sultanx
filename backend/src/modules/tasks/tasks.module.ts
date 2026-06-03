import { Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { ScheduleModule } from '@nestjs/schedule';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { LeaderBoardTaskService } from './jobs/leaderboard-task.service';
import { DailyRewardTaskService } from './jobs/daily-reward-task.service';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';

@Module({
  imports: [ScheduleModule.forRoot(), LeaderboardModule, DailyRewardModule],
  providers: [TasksService, LeaderBoardTaskService, DailyRewardTaskService],
  exports: [TasksService],
})
export class TasksModule {}
