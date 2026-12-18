import { forwardRef, Module } from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import { PlayerlevelController } from './playerlevel.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerLevel, PlayerLevelSchema } from './schemas/playerLevel.schema';
import { PlayerLevelRepository } from './repository/playerlevel.repository';
import { UserModule } from '../user/user.module';
import { GameDataModule } from '../gameData/gameData.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { AssetDataModule } from '../assetData/assetData.module';
import { RemoteConfigModule } from '../config/config.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerLevel.name, schema: PlayerLevelSchema },
    ]),
    forwardRef(() => UserModule),
    GameDataModule,
    RedisModule,
    LocalizationModule,
    GameSettingModule,
    RemoteConfigModule,
    AssetDataModule,
  ],
  controllers: [PlayerlevelController],
  providers: [PlayerlevelService, PlayerLevelRepository],
  exports: [PlayerlevelService],
})
export class PlayerlevelModule {}
