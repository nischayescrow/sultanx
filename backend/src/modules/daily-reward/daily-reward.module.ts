import { forwardRef, Module } from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { DailyRewardController } from './daily-reward.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { DailyReward, DailyRewardSchema } from './schemas/daily-reward.schema';
import {
  RewardHistory,
  RewardHistorySchema,
} from './schemas/reward-history.schema';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardHistoryRepository } from './repository/reward-history.repository';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import { RewardHistoryService } from './reward-history.service';
import { RewardProgressService } from './reward-progress.service';
import { RewardService } from './reward.service';
import { UserModule } from '../user/user.module';
import {
  RewardProgress,
  RewardProgressSchema,
} from './schemas/reward-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DailyReward.name, schema: DailyRewardSchema },
      { name: RewardProgress.name, schema: RewardProgressSchema },
      { name: RewardHistory.name, schema: RewardHistorySchema },
    ]),
    forwardRef(() => UserModule),
  ],
  controllers: [DailyRewardController],
  providers: [
    DailyRewardService,
    RewardHistoryService,
    RewardProgressService,
    DailyRewardRepository,
    RewardHistoryRepository,
    RewardProgressRepository,
    RewardService,
  ],
  exports: [DailyRewardService, RewardHistoryService, RewardProgressService],
})
export class DailyRewardModule {}
