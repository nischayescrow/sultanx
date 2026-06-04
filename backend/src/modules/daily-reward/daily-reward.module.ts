import { Module } from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { DailyRewardController } from './daily-reward.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { DailyReward, DailyRewardSchema } from './schemas/daily-reward.schema';
import {
  RewardProgress,
  RewardProgressSchema,
} from './schemas/reward-progress.schema copy';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardProgressRepository } from './repository/reward-progress.repository copy';
import { RewardProgressService } from './reward-progress.service';
import { RewardModule } from '../reward/reward.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DailyReward.name, schema: DailyRewardSchema },
      { name: RewardProgress.name, schema: RewardProgressSchema },
    ]),
    RewardModule,
    LocalizationModule
  ],
  controllers: [DailyRewardController],
  providers: [
    DailyRewardService,
    RewardProgressService,
    DailyRewardRepository,
    RewardProgressRepository,
  ],
  exports: [DailyRewardService, RewardProgressService],
})
export class DailyRewardModule {}
