import { forwardRef, Module } from '@nestjs/common';
import { GameDataTrxnService } from './game-data-transaction.service';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RedisModule } from '../redis/redis.module';
import {
  GameDataTrxn,
  GameDataTrxnSchema,
} from './schemas/game-data-transaction.schema';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import { GameDataTrxnController } from './game-data-transaction.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameDataTrxn.name, schema: GameDataTrxnSchema },
    ]),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => RedisModule),
  ],
  controllers: [GameDataTrxnController],
  providers: [GameDataTrxnService, GameDataTrxnRepository],
  exports: [GameDataTrxnService],
})
export class GameDataTrxnModule {}
