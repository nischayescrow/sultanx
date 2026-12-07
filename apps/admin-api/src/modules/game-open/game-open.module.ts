import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RedisModule } from '../redis/redis.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { GameOpenController } from './game-open.controller';
import { GameOpenService } from './game-open.service';
import { GameOpenLogRepository } from './repositories/game-open.repository';
import { GameOpenLog, GameOpenLogSchema } from './schemas/game-open.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameOpenLog.name, schema: GameOpenLogSchema },
      { name: User.name, schema: UserSchema },
    ]),
    RedisModule,
  ],
  controllers: [GameOpenController],
  providers: [GameOpenService, GameOpenLogRepository],
  exports: [GameOpenService, GameOpenLogRepository],
})
export class GameOpenModule {}
