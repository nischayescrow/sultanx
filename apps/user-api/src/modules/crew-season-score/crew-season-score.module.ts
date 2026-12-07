import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CrewSeasonScore,
  CrewSeasonScoreSchema,
} from './schemas/crew-season-score.schema';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';
import { CrewScoreSourceRepository } from './repositories/crew-score-source.repository';
import { CrewScoreRefreshScheduler } from './crew-score-refresh.scheduler';
import { CrewSeasonScoreService } from './crew-season-score.service';
import { SeasonModule } from '../season/season.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewModule } from '../crew/crew.module';
import { UserModule } from '../user/user.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CrewConfigModule } from '../crew-config/crew-config.module';
import { LocalizationModule } from '../localization/localization.module';
import { RemoteConfigModule } from '../config/config.module';
import { RankConfigModule } from '../rank-config/rank-config.module';
import { Match, MatchSchema } from '../match/schemas/match.schema';
import {
  PlayerRankState,
  PlayerRankStateSchema,
} from '../player-rank-state/schemas/player-rank-state.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewSeasonScore.name, schema: CrewSeasonScoreSchema },
      // Read-only score inputs (CrewScoreSourceRepository).
      { name: PlayerRankState.name, schema: PlayerRankStateSchema },
      { name: Match.name, schema: MatchSchema },
    ]),
    SeasonModule,
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewModule),
    forwardRef(() => UserModule),
    forwardRef(() => GameSettingModule),
    CrewConfigModule,
    LocalizationModule,
    RemoteConfigModule,
    RankConfigModule,
  ],
  providers: [
    CrewSeasonScoreService,
    CrewSeasonScoreRepository,
    CrewScoreSourceRepository,
    CrewScoreRefreshScheduler,
  ],
  exports: [CrewSeasonScoreService],
})
export class CrewSeasonScoreModule {}
