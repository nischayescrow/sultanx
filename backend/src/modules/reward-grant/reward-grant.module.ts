import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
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
import { LevelItemHandOverService } from './level-item-hand-over.service';
import { LevelItemHandOverJob } from './level-item-hand-over.job';
import { RewardGrantController } from './reward-grant.controller';
import { UserModule } from '../user/user.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { RenameCardCreditsModule } from '../rename-card/rename-card-credits.module';
import { AbHooksModule } from '../ab-hooks/ab-hooks.module';
import { InboxModule } from '../inbox/inbox.module';
import { ClockModule } from '../clock/clock.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';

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
    AccountPurgeModule,
    RenameCardCreditsModule,
    // BF16: EX-007 daily mission RC arm.
    AbHooksModule,
    // BF71: NT-042 with a level item handed over later.
    forwardRef(() => InboxModule),
    ClockModule,
  ],
  controllers: [RewardGrantController],
  providers: [
    RewardGrantRepository,
    RewardGrantService,
    AchievementRewardService,
    RankRewardService,
    MissionRewardService,
    LevelRewardService,
    LevelItemHandOverService,
    LevelItemHandOverJob,
  ],
  exports: [
    RewardGrantService,
    AchievementRewardService,
    RankRewardService,
    MissionRewardService,
    LevelRewardService,
    LevelItemHandOverService,
  ],
})
export class RewardGrantModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly grants: RewardGrantService,
  ) {}

  /** Account deletion: this Captain's grant rows (Maulik 9). */
  onModuleInit() {
    this.purge.register('reward-grant', ({ userId }) =>
      this.grants.deleteByUserId(userId),
    );
  }
}
