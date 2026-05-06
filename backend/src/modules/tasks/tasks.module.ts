import { Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { ScheduleModule } from '@nestjs/schedule';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { LeaderBoardTaskService } from './jobs/leaderboard-task.service';
import { DailyRewardTaskService } from './jobs/daily-reward-task.service';

@Module({
  imports: [ScheduleModule.forRoot(), LeaderboardModule],
  providers: [TasksService, LeaderBoardTaskService, DailyRewardTaskService],
})
export class TasksModule {}
