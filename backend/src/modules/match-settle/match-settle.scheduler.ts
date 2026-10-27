import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';

export const MATCH_SETTLE_QUEUE = 'match-settle';
const JOB_NAME = 'settle';

type SettleHandler = (matchId: string) => Promise<void>;

/**
 * BullMQ `match-settle` (P1 T22): one job per ended match. The handler is
 * idempotent (participant CAS + step markers + ledger keys), so a retry or a
 * duplicate job never pays twice.
 */
@Injectable()
export class MatchSettleScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MatchSettleScheduler.name);
  private queue?: Queue;
  private worker?: Worker;
  private handler?: SettleHandler;

  constructor(@Inject(BULLMQ_REDIS) private readonly redis: Redis) {}

  onModuleInit(): void {
    this.queue = new Queue(MATCH_SETTLE_QUEUE, {
      connection: this.redis,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    });
    this.worker = new Worker(
      MATCH_SETTLE_QUEUE,
      async (job: Job<{ matchId: string }>) => {
        if (this.handler) await this.handler(job.data.matchId);
      },
      { connection: this.redis, concurrency: 4 },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.warn(`match-settle job ${job?.id} failed: ${error}`);
    });
    this.worker.on('error', (error) => {
      if (this.worker?.closing) return;
      this.logger.error(`match-settle worker error: ${String(error)}`);
    });
  }

  setHandler(handler: SettleHandler): void {
    this.handler = handler;
  }

  /** Never throws: the recovery sweep picks up a match whose enqueue failed. */
  async enqueue(matchId: string): Promise<void> {
    try {
      await this.queue?.add(
        JOB_NAME,
        { matchId },
        { jobId: `${matchId}-settle` },
      );
    } catch (err) {
      this.logger.error(`match-settle enqueue ${matchId}: ${String(err)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
