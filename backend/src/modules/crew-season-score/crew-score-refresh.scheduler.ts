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

export const CREW_SCORE_QUEUE = 'crew-score';
const JOB_NAME = 'recompute';
/** A settle's crew refresh waits this long, so crewmates' matches coalesce. */
export const CREW_SCORE_REFRESH_DELAY_MS = 5_000;
/**
 * Per-crew deduplication window (BullMQ throttle mode). Shorter than the
 * delay, so the key is gone before the job reads, and a settle during the run
 * queues the next refresh instead of being dropped.
 */
export const CREW_SCORE_DEDUP_TTL_MS = 4_000;

type RefreshHandler = (crewId: string) => Promise<void>;

/**
 * BullMQ `crew-score` (W1): the crew season score is an average over every
 * member's season matches, so a ranked settle queues one delayed refresh per
 * crew instead of recomputing inline. 20 crewmates settling within the window
 * cost one recompute, and the settle no longer waits on it.
 */
@Injectable()
export class CrewScoreRefreshScheduler
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(CrewScoreRefreshScheduler.name);
  private queue?: Queue;
  private worker?: Worker;
  private handler?: RefreshHandler;

  constructor(@Inject(BULLMQ_REDIS) private readonly redis: Redis) {}

  onModuleInit(): void {
    this.queue = new Queue(CREW_SCORE_QUEUE, {
      connection: this.redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    });
    this.worker = new Worker(
      CREW_SCORE_QUEUE,
      async (job: Job<{ crewId: string }>) => {
        if (this.handler) await this.handler(job.data.crewId);
      },
      { connection: this.redis, concurrency: 4 },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.warn(`crew-score job ${job?.id} failed: ${error}`);
    });
    this.worker.on('error', (error) => {
      if (this.worker?.closing) return;
      this.logger.error(`crew-score worker error: ${String(error)}`);
    });
  }

  setHandler(handler: RefreshHandler): void {
    this.handler = handler;
  }

  /** False when the job could not be queued (the caller recomputes inline). */
  async enqueue(crewId: string): Promise<boolean> {
    if (!this.queue) return false;
    try {
      await this.queue.add(
        JOB_NAME,
        { crewId },
        {
          delay: CREW_SCORE_REFRESH_DELAY_MS,
          deduplication: {
            id: `crew-score:${crewId}`,
            ttl: CREW_SCORE_DEDUP_TTL_MS,
          },
        },
      );
      return true;
    } catch (err) {
      this.logger.error(`crew-score enqueue ${crewId}: ${String(err)}`);
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
