import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameDataModule } from '../game-data/game-data.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { PlayerlevelController } from './playerlevel.controller';
import { PlayerlevelService } from './playerlevel.service';
import { PlayerLevelRepository } from './repositories/playerlevel.repository';
import { PlayerLevel, PlayerLevelSchema } from './schemas/playerLevel.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerLevel.name, schema: PlayerLevelSchema },
    ]),
    GameDataModule,
    RedisModule,
    LocalizationModule,
  ],
  controllers: [PlayerlevelController],
  providers: [PlayerlevelService, PlayerLevelRepository],
  exports: [PlayerlevelService],
})
export class PlayerlevelModule {}
