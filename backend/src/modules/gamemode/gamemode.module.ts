import { Module } from '@nestjs/common';
import { GamemodeService } from './gamemode.service';
import { GamemodeController } from './gamemode.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { GameMode, GameModeSchema } from './schemas/gameMode.schema';
import { GameModeRepository } from './repository/gamemode.repository';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameMode.name, schema: GameModeSchema },
    ]),
    LocalizationModule,
    GameSettingModule,
    RedisModule,
  ],
  controllers: [GamemodeController],
  providers: [GamemodeService, GameModeRepository],
  exports: [GamemodeService],
})
export class GamemodeModule {}
