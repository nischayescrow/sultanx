import { Job, Worker } from 'bullmq';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';
import Redis from 'ioredis';
import { GameDataTrxnService } from '@/modules/game-data-transaction/game-data-transaction.service';
import { JobName, QueueName } from '../queue.constants';

@Injectable()
export class GameDataTrxnWorker implements OnModuleInit {
  constructor(
    @Inject(BULLMQ_REDIS)
    private readonly redisClient: Redis,
    private readonly gameDataTrxnService: GameDataTrxnService,
  ) {}

  /** Subscribe to game-data transaction queue for default and audit-only jobs. */
  onModuleInit() {
    new Worker(QueueName.GAME_DATA_TRXN, this.processJob.bind(this), {
      connection: this.redisClient,
    });
  }

  /** Run asset transaction seeding or bulk audit writes from queued payloads. */
  private async processJob(job: Job) {
    console.log('Worker is runing...');
    switch (job.name) {
      case JobName.CREATE_DEFAULT_ASSET_TRXNS: {
        await this.gameDataTrxnService.createDefaultAstTrxns(job.data.userId);
        break;
      }
      case JobName.CREATE_ASSET_TRXNS: {
        await this.gameDataTrxnService.createAuditOnlyMany(job.data.trxns ?? []);
        break;
      }
    }
  }
}
