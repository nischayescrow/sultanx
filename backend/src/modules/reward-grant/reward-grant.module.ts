import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WalletModule } from '../wallet/wallet.module';
import { RemoteConfigModule } from '../config/config.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { GameDataModule } from '../gameData/gameData.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { AchievementModule } from '../achievement/achievement.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import {
  RewardGrant,
  RewardGrantSchema,
  RewardSeasonRun,
  RewardSeasonRunSchema,
} from './schemas/reward-grant.schema';
import { RewardGrantRepository } from './repositories/reward-grant.repository';
import { RewardGrantService } from './reward-grant.service';
import { AchievementRewardService } from './achievement-reward.service';
import { RankRewardService } from './rank-reward.service';
import { MissionRewardService } from './mission-reward.service';
import { LevelRewardService } from './level-reward.service';
import { RewardGrantController } from './reward-grant.controller';
import { UserModule } from '../user/user.module';

/**
 * MF5 reward payouts: achievement tiers, rank promotion RC, rank-up items,
 * season-end trails and mission RC (+ M08 level-ups), all through the ledger + inventory with
 * one unique grant key each. The triggers (match settle, mission progress)
 * call these services; the only route is the ADM-46 stats read.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RewardGrant.name, schema: RewardGrantSchema },
      { name: RewardSeasonRun.name, schema: RewardSeasonRunSchema },
    ]),
    forwardRef(() => WalletModule),
    RemoteConfigModule,
    AssetDataModule,
    GameDataModule,
    forwardRef(() => GameDataTrxnModule),
    forwardRef(() => PlayerInventoryModule),
    AchievementModule,
    PlayerRankModule,
    AnalyticsModule,
    forwardRef(() => UserModule),
  ],
  controllers: [RewardGrantController],
  providers: [
    RewardGrantRepository,
    RewardGrantService,
    AchievementRewardService,
    RankRewardService,
    MissionRewardService,
    LevelRewardService,
  ],
  exports: [
    RewardGrantService,
    AchievementRewardService,
    RankRewardService,
    MissionRewardService,
    LevelRewardService,
  ],
})
export class RewardGrantModule {}
