import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PlayerRankState,
  PlayerRankStateSchema,
} from './schemas/player-rank-state.schema';
import {
  SeasonRankResetRun,
  SeasonRankResetRunSchema,
} from './schemas/season-rank-reset-run.schema';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { PlayerRankStateService } from './player-rank-state.service';
import { RankProgressionService } from './rank-progression.service';
import { RankMatchSettleService } from './rank-match-settle.service';
import { SeasonRankResetService } from './season-rank-reset.service';
import { PlayerRankStateController } from './player-rank-state.controller';
import { SeasonModule } from '../season/season.module';
import { UserModule } from '../user/user.module';
import { RankConfigModule } from '../rank-config/rank-config.module';
import { PlayerRankModule } from '../player-rank/player-rank.module';
import { RankProgressModule } from '../rank-progress/rank-progress.module';
import { GameDataModule } from '../gameData/gameData.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { GameDataTrxnModule } from '../game-data-transaction/game-data-transaction.module';
import { QueueModule } from '../queue/queue.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { TestAccountLookupModule } from '../test-account/test-account-lookup.module';
import { SeasonTrailService } from './season-trail.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerRankState.name, schema: PlayerRankStateSchema },
      { name: SeasonRankResetRun.name, schema: SeasonRankResetRunSchema },
    ]),
    SeasonModule,
    RankConfigModule,
    PlayerRankModule,
    GameDataModule,
    AssetDataModule,
    GameDataTrxnModule,
    QueueModule,
    LocalizationModule,
    GameSettingModule,
    forwardRef(() => RankProgressModule),
    forwardRef(() => UserModule),
    forwardRef(() => RewardGrantModule),
    RemoteConfigModule,
    ClockModule,
    TestAccountLookupModule,
  ],
  controllers: [PlayerRankStateController],
  providers: [
    PlayerRankStateService,
    PlayerRankStateRepository,
    RankProgressionService,
    RankMatchSettleService,
    SeasonRankResetService,
    SeasonTrailService,
  ],
  exports: [
    PlayerRankStateService,
    RankProgressionService,
    RankMatchSettleService,
    SeasonRankResetService,
    SeasonTrailService,
  ],
})
export class PlayerRankStateModule {}
