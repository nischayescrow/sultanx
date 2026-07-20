import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameDataModule } from '../game-data/game-data.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { UserModule } from '../user/user.module';
import { DailyRewardController } from './daily-reward.controller';
import { DailyRewardService } from './daily-reward.service';
import { DailyRewardRepository } from './repositories/daily-reward.repository';
import { RewardProgressRepository } from './repositories/reward-progress.repository';
import { RewardProgressService } from './reward-progress.service';
import { DailyReward, DailyRewardSchema } from './schemas/daily-reward.schema';
import {
  RewardProgress,
  RewardProgressSchema,
} from './schemas/reward-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DailyReward.name, schema: DailyRewardSchema },
      { name: RewardProgress.name, schema: RewardProgressSchema },
    ]),
    forwardRef(() => GameDataModule),
    LocalizationModule,
    RedisModule,
    forwardRef(() => UserModule),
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
