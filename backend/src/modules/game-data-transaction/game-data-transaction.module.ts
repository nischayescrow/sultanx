import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { GameDataTrxnController } from './game-data-transaction.controller';
import { GameDataTrxnService } from './game-data-transaction.service';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import {
  GameDataTrxn,
  GameDataTrxnSchema,
} from './schemas/game-data-transaction.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameDataTrxn.name, schema: GameDataTrxnSchema },
      { name: User.name, schema: UserSchema },
    ]),
    LocalizationModule,
    RedisModule,
  ],
  controllers: [GameDataTrxnController],
  providers: [GameDataTrxnService, GameDataTrxnRepository],
  exports: [GameDataTrxnService, GameDataTrxnRepository],
})
export class GameDataTransactionModule {}
