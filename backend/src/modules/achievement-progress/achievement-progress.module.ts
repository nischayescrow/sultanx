import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Achievement,
  AchievementSchema,
} from '../achievement/schemas/achievement.schema';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { GameMode, GameModeSchema } from '../gamemode/schemas/gameMode.schema';
import {
  MatchHistory,
  MatchHistorySchema,
} from '../match-history/schemas/match-history.schema';
import {
  MatchPlayerData,
  MatchPlayerDataSchema,
} from '../match-player-data/schemas/match-players-data.schema';
import { GameDataModule } from '../game-data/game-data.module';
import { RedisModule } from '../redis/redis.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { AchievementProgressController } from './achievement-progress.controller';
import { AchievementProgressService } from './achievement-progress.service';
import { AchievementProgressRepository } from './repositories/achievement-progress.repository';
import {
  AchievementProgress,
  AchievementProgressSchema,
} from './schemas/achievement-progress.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AchievementProgress.name, schema: AchievementProgressSchema },
      { name: Achievement.name, schema: AchievementSchema },
      { name: User.name, schema: UserSchema },
      { name: GameMode.name, schema: GameModeSchema },
      { name: MatchHistory.name, schema: MatchHistorySchema },
      { name: MatchPlayerData.name, schema: MatchPlayerDataSchema },
    ]),
    GameSettingModule,
    GameDataModule,
    RedisModule,
  ],
  controllers: [AchievementProgressController],
  providers: [AchievementProgressService, AchievementProgressRepository],
  exports: [AchievementProgressService, AchievementProgressRepository],
})
export class AchievementProgressModule {}
