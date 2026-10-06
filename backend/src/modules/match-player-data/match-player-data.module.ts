import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { UserModule } from '../user/user.module';
import {
  MatchPlayerData,
  MatchPlayerDataSchema,
} from './schemas/match-players-data.schema';
import { MatchPlayerDataController } from './match-player-data.controller';
import { MatchPlayerDataService } from './match-player-data.service';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchHistoryModule } from '../match-history/match-history.module';
import { RecentPlayerModule } from '../recent-player/recent-player.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { AchievementProgressModule } from '../achievement-progress/achievement-progress.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { ScoreConfigModule } from '../score-config/score-config.module';
import { PlayerRankStateModule } from '../player-rank-state/player-rank-state.module';
import { MissionModule } from '../mission/mission.module';
import { CrewSeasonScoreModule } from '../crew-season-score/crew-season-score.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchPlayerData.name, schema: MatchPlayerDataSchema },
    ]),
    GamemodeModule,
    ScoreConfigModule,
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => UserModule),
    forwardRef(() => MatchHistoryModule),
    forwardRef(() => RecentPlayerModule),
    LeaderboardModule,
    forwardRef(() => AchievementProgressModule),
    GameSettingModule,
    LocalizationModule,
    RedisModule,
    MissionModule,
    forwardRef(() => CrewSeasonScoreModule),
  ],
  controllers: [MatchPlayerDataController],
  providers: [MatchPlayerDataService, MatchPlayerDataRepository],
  exports: [MatchPlayerDataService],
})
export class MatchPlayerDataModule {}
