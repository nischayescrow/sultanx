import { Job, Worker } from 'bullmq';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';
import Redis from 'ioredis';
import { GameDataTrxnService } from '@/modules/game-data-transaction/game-data-transaction.service';
import { JobName, QueueName } from '../queue.constants';

@Injectable()
export class GameDataTrxnWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GameDataTrxnWorker.name);
  private worker?: Worker;

  constructor(
    @Inject(BULLMQ_REDIS)
    private readonly redisClient: Redis,
    private readonly gameDataTrxnService: GameDataTrxnService,
  ) {}

  /** Subscribe to game-data transaction queue for default and audit-only jobs. */
  onModuleInit() {
    this.worker = new Worker(
      QueueName.GAME_DATA_TRXN,
      this.processJob.bind(this),
      {
        connection: this.redisClient,
      },
    );

    this.worker.on('failed', (job, error) => {
      this.logger.warn(
        `GameDataTrxn job failed id=${job?.id} name=${job?.name}: ${error}`,
      );
    });

    // Without a listener an 'error' event throws; ignore the expected
    // "Connection is closed" once the worker is shutting down.
    this.worker.on('error', (error) => {
      if (this.worker?.closing) return;
      this.logger.error(`GameDataTrxn worker error: ${error}`);
    });
  }

  /** Run asset transaction seeding or bulk audit writes from queued payloads. */
  private async processJob(job: Job) {
    this.logger.debug(
      `Processing gameDataTrxn job name=${job.name} id=${job.id}`,
    );

    switch (job.name) {
      case JobName.CREATE_DEFAULT_ASSET_TRXNS: {
        await this.gameDataTrxnService.createDefaultAstTrxns(job.data.userId);
        break;
      }
      case JobName.CREATE_ASSET_TRXNS: {
        await this.gameDataTrxnService.createAuditOnlyMany(
          job.data.trxns ?? [],
        );
        break;
      }
      default: {
        this.logger.warn(
          `Unknown gameDataTrxn job name=${job.name} id=${job.id}`,
        );
        throw new Error(`Unknown gameDataTrxn job: ${job.name}`);
      }
    }
  }

  /** Stop the game-data transaction worker cleanly. */
  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
