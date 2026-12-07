import { forwardRef, Module } from '@nestjs/common';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { GamemodeService } from './gamemode.service';
import { GamemodeController } from './gamemode.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { GameMode, GameModeSchema } from './schemas/gameMode.schema';
import { GameModeRepository } from './repositories/gamemode.repository';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { AchievementModule } from '../achievement/achievement.module';
import { ChallengeModule } from '../challenge/challenge.module';
import { ScoreConfigModule } from '../score-config/score-config.module';
import { MatchHistoryModule } from '../match-history/match-history.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameMode.name, schema: GameModeSchema },
    ]),
    LocalizationModule,
    RedisModule,
    forwardRef(() => LeaderboardModule),
    forwardRef(() => AchievementModule),
    forwardRef(() => ChallengeModule),
    forwardRef(() => ScoreConfigModule),
    forwardRef(() => MatchHistoryModule),
  ],
  controllers: [GamemodeController],
  providers: [GamemodeService, GameModeRepository],
  exports: [GamemodeService],
})
export class GamemodeModule {}
