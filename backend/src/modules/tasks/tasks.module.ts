import { forwardRef, Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { ScheduleModule } from '@nestjs/schedule';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { LeaderBoardTaskService } from './jobs/leaderboard-task.service';
import { DailyRewardTaskService } from './jobs/daily-reward-task.service';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { UserTaskService } from './jobs/user-task.service';
import { RankDecayTaskService } from './jobs/rank-decay-task.service';
import { UserModule } from '../user/user.module';
import { DeleteAccReqModule } from '../delete-acc-req/delete-acc-req.module';
import { PlayerRankStateModule } from '../player-rank-state/player-rank-state.module';
import { PlateLeaseModule } from '../plate-lease/plate-lease.module';
import { AppStatusModule } from '../app-status/app-status.module';
import { AppStatusTaskService } from './jobs/app-status-task.service';
import { SeasonTrailTaskService } from './jobs/season-trail-task.service';
import { CrewSeasonTaskService } from './jobs/crew-season-task.service';
import { CrewSeasonScoreModule } from '../crew-season-score/crew-season-score.module';
@Module({
  imports: [
    ScheduleModule.forRoot(),
    LeaderboardModule,
    DailyRewardModule,
    forwardRef(() => UserModule),
    forwardRef(() => DeleteAccReqModule),
    forwardRef(() => PlayerRankStateModule),
    PlateLeaseModule,
    AppStatusModule,
    forwardRef(() => CrewSeasonScoreModule),
  ],
  providers: [
    TasksService,
    LeaderBoardTaskService,
    DailyRewardTaskService,
    UserTaskService,
    RankDecayTaskService,
    AppStatusTaskService,
    SeasonTrailTaskService,
    CrewSeasonTaskService,
  ],
  exports: [TasksService],
})
export class TasksModule {}
