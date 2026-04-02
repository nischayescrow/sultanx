import { Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { ScheduleModule } from '@nestjs/schedule';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { LeaderBoardTaskService } from './jobs/leaderboard-task.service';

@Module({
  imports: [ScheduleModule.forRoot(), LeaderboardModule],
  providers: [TasksService, LeaderBoardTaskService],
})
export class TasksModule {}
