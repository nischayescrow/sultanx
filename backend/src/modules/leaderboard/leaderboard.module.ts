import { forwardRef, Module } from '@nestjs/common';
import { RemoteConfigModule } from '../config/config.module';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardController } from './leaderboard.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Leaderboard, LeaderboardSchema } from './schemas/leaderboard.schema';
import { UserModule } from '../user/user.module';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { SeasonModule } from '../season/season.module';
import { FriendReqModule } from '../friend-req/friend-req.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';
import { RankConfigModule } from '../rank-config/rank-config.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { LadderBoardService } from './ladder-board.service';
import { LadderSourceRepository } from './repositories/ladder-source.repository';
import {
  PlayerRankState,
  PlayerRankStateSchema,
} from '../player-rank-state/schemas/player-rank-state.schema';
import { Match, MatchSchema } from '../match/schemas/match.schema';
import {
  MatchPlayerData,
  MatchPlayerDataSchema,
} from '../match-player-data/schemas/match-players-data.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Leaderboard.name, schema: LeaderboardSchema },
      // M14 board inputs, read-only (LadderSourceRepository).
      { name: PlayerRankState.name, schema: PlayerRankStateSchema },
      { name: Match.name, schema: MatchSchema },
      { name: MatchPlayerData.name, schema: MatchPlayerDataSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => FriendReqModule),
    GamemodeModule,
    SeasonModule,
    GameSettingModule,
    LocalizationModule,
    RankConfigModule,
    AssetDataModule,
    // Leaderboards #36: `starter` blank placeholder art keys on board reads.
    RemoteConfigModule,
  ],
  controllers: [LeaderboardController],
  providers: [
    LeaderboardService,
    LeaderboardRepository,
    LadderBoardService,
    LadderSourceRepository,
  ],
  exports: [LeaderboardService, LadderBoardService],
})
export class LeaderboardModule {}
