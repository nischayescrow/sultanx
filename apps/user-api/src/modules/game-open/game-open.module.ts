import { Module } from '@nestjs/common';
import { GameOpenService } from './game-open.service';
import { GameOpenController } from './game-open.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { GameOpenLog, GameOpenLogSchema } from './schemas/game-open.schema';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameOpenLog.name, schema: GameOpenLogSchema },
    ]),
    RedisModule,
    LocalizationModule,
    GameSettingModule,
  ],
  controllers: [GameOpenController],
  providers: [GameOpenService, GameOpenLogRepository],
  exports: [GameOpenService],
})
export class GameOpenModule {}
