import { forwardRef, Module } from '@nestjs/common';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { GamemodeService } from './gamemode.service';
import { GamemodeController } from './gamemode.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { GameMode, GameModeSchema } from './schemas/gameMode.schema';
import { GameModeRepository } from './repositories/gamemode.repository';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameMode.name, schema: GameModeSchema },
    ]),
    LocalizationModule,
    RedisModule,
    forwardRef(() => LeaderboardModule),
  ],
  controllers: [GamemodeController],
  providers: [GamemodeService, GameModeRepository],
  exports: [GamemodeService],
})
export class GamemodeModule {}
