import { Module } from '@nestjs/common';
import { QueueService } from './queue.service';
import { QueueController } from './queue.controller';
import { BullModule } from '@nestjs/bullmq';
import { GameDataTrxnWorker } from './workers/gameDataTrxn.worker';
import { GameDataTrxnModule } from '@/modules/game-data-transaction/game-data-transaction.module';

@Module({
  imports: [
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST!,
        port: parseInt(process.env.REDIS_PORT!),
        username: process.env.REDIS_USERNAME,
        password: process.env.REDIS_PASSWORD,
        maxRetriesPerRequest: null,
      },
    }),
    GameDataTrxnModule,
  ],
  controllers: [QueueController],
  providers: [QueueService, GameDataTrxnWorker],
  exports: [QueueService],
})
export class QueueModule {}
