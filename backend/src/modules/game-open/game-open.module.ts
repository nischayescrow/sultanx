import { Module } from '@nestjs/common';
import { GameOpenService } from './game-open.service';
import { GameOpenController } from './game-open.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { GameOpenLog, GameOpenLogSchema } from './schemas/game-open.schema';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import { DailyRewardModule } from '../daily-reward/daily-reward.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameOpenLog.name, schema: GameOpenLogSchema },
    ]),
    DailyRewardModule,
    RedisModule,
  ],
  controllers: [GameOpenController],
  providers: [GameOpenService, GameOpenLogRepository],
  exports: [GameOpenService],
})
export class GameOpenModule {}
