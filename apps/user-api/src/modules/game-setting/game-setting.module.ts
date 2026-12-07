import { forwardRef, Module } from '@nestjs/common';
import { GameSettingService } from './game-setting.service';
import { GameSettingController } from './game-setting.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { GameSetting, GameSettingSchema } from './schemas/game-setting.schema';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { UserModule } from '../user/user.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameSetting.name, schema: GameSettingSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => RedisModule),
    LocalizationModule,
  ],
  controllers: [GameSettingController],
  providers: [GameSettingService, GameSettingRepository],
  exports: [GameSettingService],
})
export class GameSettingModule {}
