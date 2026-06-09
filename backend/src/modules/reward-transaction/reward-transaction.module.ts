import { forwardRef, Module } from '@nestjs/common';
import { RewardTransactionService } from './reward-transaction.service';
import { RewardTransactionController } from './reward-transaction.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  RewardTrnx,
  RewardTrnxSchema,
} from './schemas/reward-transaction.schema';
import { RewardTrxnRepository } from './repositories/reward-transaction.repository';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RewardTrnx.name, schema: RewardTrnxSchema },
    ]),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => RedisModule),
  ],
  controllers: [RewardTransactionController],
  providers: [RewardTransactionService, RewardTrxnRepository],
  exports: [RewardTransactionService],
})
export class RewardTransactionModule {}
