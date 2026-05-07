import { Module } from '@nestjs/common';
import { RewardTransactionService } from './reward-transaction.service';
import { RewardTransactionController } from './reward-transaction.controller';

@Module({
  controllers: [RewardTransactionController],
  providers: [RewardTransactionService],
})
export class RewardTransactionModule {}
