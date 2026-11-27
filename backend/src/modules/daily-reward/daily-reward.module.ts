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
import { UserDailyRewardService } from './userDailyRewardService.service';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { GameDataModule } from '../gameData/gameData.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { LevelProgressModule } from '../level-progress/level-progress.module';
import { QueueModule } from '../queue/queue.module';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { WalletModule } from '../wallet/wallet.module';
import { LxpBoostModule } from '../lxp-boost/lxp-boost.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { DailyClaim, DailyClaimSchema } from './schemas/daily-claim.schema';
import { DailyClaimRepository } from './repository/daily-claim.repository';
import { DailyCalendarService } from './daily-calendar.service';
import { StoreFrontDataModule } from '../store/store-front-data.module';
import { AbHooksModule } from '../ab-hooks/ab-hooks.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DailyReward.name, schema: DailyRewardSchema },
      { name: RewardProgress.name, schema: RewardProgressSchema },
      { name: DailyClaim.name, schema: DailyClaimSchema },
    ]),
    forwardRef(() => UserModule),
    GameDataModule,
    AssetDataModule,
    GameDataTrxnModule,
    GameSettingModule,
    LocalizationModule,
    RedisModule,
    forwardRef(() => LevelProgressModule),
    QueueModule,
    // M17: the Day 5 drop-car rental (DAILY_RENTAL_GRANTER).
    StoreFrontDataModule,
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => WalletModule),
    LxpBoostModule,
    AnalyticsModule,
    // BF16: EX-006 Day 1 / Day 4 RC arm.
    AbHooksModule,
  ],
  controllers: [DailyRewardController],
  providers: [
    DailyRewardService,
    RewardProgressService,
    DailyRewardRepository,
    RewardProgressRepository,
    UserDailyRewardService,
    DailyClaimRepository,
    DailyCalendarService,
  ],
  exports: [
    DailyRewardService,
    RewardProgressService,
    UserDailyRewardService,
    DailyCalendarService,
  ],
})
export class DailyRewardModule {}
