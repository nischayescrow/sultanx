import { forwardRef, Module } from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { DailyRewardController } from './daily-reward.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { DailyReward, DailyRewardSchema } from './schemas/daily-reward.schema';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import { RewardProgressService } from './reward-progress.service';
import { UserModule } from '../user/user.module';
import {
  RewardProgress,
  RewardProgressSchema,
} from './schemas/reward-progress.schema';
import { RewardTransactionModule } from '../reward-transaction/reward-transaction.module';
import { Reward } from '../reward/schemas/reward.schema';
import { RewardItemModule } from '../reward-item/reward-item.module';
import { UserDailyRewardService } from './userDailyRewardService.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DailyReward.name, schema: DailyRewardSchema },
      { name: RewardProgress.name, schema: RewardProgressSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => Reward),
    RewardItemModule,
    RewardTransactionModule,
  ],
  controllers: [DailyRewardController],
  providers: [
    DailyRewardService,
    RewardProgressService,
    DailyRewardRepository,
    RewardProgressRepository,
    UserDailyRewardService,
  ],
  exports: [DailyRewardService, RewardProgressService],
})
export class DailyRewardModule {}
