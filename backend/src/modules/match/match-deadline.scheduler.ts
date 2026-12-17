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
import { MATCH_DEADLINE_QUEUE } from './match.constants';

const JOB_NAME = 'deadline';

export type DeadlineKind = 'start' | 'end' | 'silent';
type DeadlineHandler = (matchId: string) => Promise<void>;

/**
 * BullMQ `match-deadline` (P1 T13): a delayed job per match that cancels an
 * open match nobody started, and at end + 60 s marks missing players
 * disconnected. The handler is idempotent and re-checks the match state.
 */
@Injectable()
export class MatchDeadlineScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MatchDeadlineScheduler.name);
  private queue?: Queue;
  private worker?: Worker;
  private handler?: DeadlineHandler;

  constructor(@Inject(BULLMQ_REDIS) private readonly redis: Redis) {}

  onModuleInit(): void {
    this.queue = new Queue(MATCH_DEADLINE_QUEUE, {
      connection: this.redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    });
    this.worker = new Worker(
      MATCH_DEADLINE_QUEUE,
      async (job: Job<{ matchId: string }>) => {
        if (this.handler) await this.handler(job.data.matchId);
      },
      { connection: this.redis },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.warn(`match-deadline job ${job?.id} failed: ${error}`);
    });
    // Without a listener an 'error' event throws; ignore the expected
    // "Connection is closed" once the worker is shutting down.
    this.worker.on('error', (error) => {
      if (this.worker?.closing) return;
      this.logger.error(`match-deadline worker error: ${String(error)}`);
    });
  }

  setHandler(handler: DeadlineHandler): void {
    this.handler = handler;
  }

  /** Never fails the request: the deadline is re-checked lazily on later calls. */
  async schedule(matchId: string, at: Date, kind: DeadlineKind): Promise<void> {
    try {
      await this.queue?.add(
        JOB_NAME,
        { matchId },
        {
          delay: Math.max(0, at.getTime() - Date.now()),
          jobId: `${matchId}-${kind}`,
        },
      );
    } catch (err) {
      this.logger.error(`match-deadline schedule ${matchId}: ${String(err)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}
