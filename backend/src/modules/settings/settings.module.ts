import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { RemoteConfigModule } from '../config/config.module';
import { InboxModule } from '../inbox/inbox.module';
import { ClockModule } from '../clock/clock.module';
import { UserModule } from '../user/user.module';
import { UserAuthProviderModule } from '../user-auth-provider/user-auth-provider.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { WalletModule } from '../wallet/wallet.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { LxpBoostModule } from '../lxp-boost/lxp-boost.module';
import { LevelProgressModule } from '../level-progress/level-progress.module';
import { AchievementProgressModule } from '../achievement-progress/achievement-progress.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { MatchSettleModule } from '../match-settle/match-settle.module';
import { PlaySessionModule } from '../play-session/play-session.module';
import { PlateAuctionModule } from '../plate-auction/plate-auction.module';
import { PlatesModule } from '../plates/plates.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import { BattlePassModule } from '../battle-pass/battle-pass.module';
import { LiveEventsModule } from '../live-events/live-events.module';
import { AccountExportSources } from './account-export.sources';
import { DataExport, DataExportSchema } from './schemas/data-export.schema';
import { DataExportRepository } from './repositories/data-export.repository';
import { DataExportService } from './data-export.service';
import { DataExportTaskService } from './jobs/data-export-task.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

/** M12 Settings and account management (canvas 7). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DataExport.name, schema: DataExportSchema },
    ]),
    forwardRef(() => GameSettingModule),
    forwardRef(() => InboxModule),
    // SET-14 export reads each module's own export hook.
    forwardRef(() => UserModule),
    forwardRef(() => UserAuthProviderModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => WalletModule),
    forwardRef(() => RewardGrantModule),
    forwardRef(() => DailyRewardModule),
    forwardRef(() => LxpBoostModule),
    forwardRef(() => LevelProgressModule),
    forwardRef(() => AchievementProgressModule),
    forwardRef(() => MatchPlayerDataModule),
    forwardRef(() => MatchSettleModule),
    forwardRef(() => PlaySessionModule),
    forwardRef(() => PlateAuctionModule),
    forwardRef(() => PlatesModule),
    forwardRef(() => BattlePassModule),
    forwardRef(() => LiveEventsModule),
    RemoteConfigModule,
    ClockModule,
    AccountPurgeModule,
  ],
  controllers: [SettingsController],
  providers: [
    SettingsService,
    DataExportService,
    DataExportRepository,
    AccountExportSources,
    DataExportTaskService,
  ],
  exports: [SettingsService, DataExportService],
})
export class SettingsModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly dataExportService: DataExportService,
  ) {}

  onModuleInit() {
    // SET-14 export requests and their files.
    this.purge.register('data-exports', ({ userId }) =>
      this.dataExportService.deleteByUserId(userId),
    );
  }
}
