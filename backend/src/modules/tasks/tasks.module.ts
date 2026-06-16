import { forwardRef, Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { ScheduleModule } from '@nestjs/schedule';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { LeaderBoardTaskService } from './jobs/leaderboard-task.service';
import { DailyRewardTaskService } from './jobs/daily-reward-task.service';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { UserTaskService } from './jobs/user-task.service';
import { UserModule } from '../user/user.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    LeaderboardModule,
    DailyRewardModule,
    forwardRef(() => UserModule),
    forwardRef(() => DeleteAccReqModule),
  ],
  providers: [
    TasksService,
    LeaderBoardTaskService,
    DailyRewardTaskService,
    UserTaskService,
  ],
  exports: [TasksService],
})
export class TasksModule {}
