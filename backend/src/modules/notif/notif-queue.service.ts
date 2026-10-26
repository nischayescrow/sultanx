import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Job, JobsOptions, Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';

export const NOTIF_TRIGGER_QUEUE = 'notif-trigger';
export const NOTIF_SCHEDULER_QUEUE = 'notif-scheduler';
export const NOTIF_DEAD_LETTER_QUEUE = 'notif-dead-letter';

/** Architecture "Scheduler": one job every 15 minutes. */
export const NOTIF_TICK_MS = 15 * 60 * 1000;

export type NotifJobName = 'send' | 'retry';
type Handler = (name: NotifJobName, data: unknown) => Promise<void>;
type TickHandler = () => Promise<void>;

/**
 * BullMQ for pushes (Architecture "Trigger engine" + "Scheduler"):
 * - `notif-trigger`: server events and deferred sends → send service
 *   (at-least-once; the send_log claim key makes it effectively once);
 * - `notif-scheduler`: a repeating 15-minute tick for local-time buckets;
 * - `notif-dead-letter`: sends that failed 3 times (kept for the monitor).
 */
@Injectable()
export class NotifQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotifQueueService.name);
  private trigger?: Queue;
  private scheduler?: Queue;
  private deadLetter?: Queue;
  private workers: Worker[] = [];
  private handler?: Handler;
  private tick?: TickHandler;

  constructor(@Inject(BULLMQ_REDIS) private readonly redis: Redis) {}

  async onModuleInit(): Promise<void> {
    const opts = {
      connection: this.redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 500,
        removeOnFail: 500,
      } satisfies JobsOptions,
    };
    this.trigger = new Queue(NOTIF_TRIGGER_QUEUE, opts);
    this.scheduler = new Queue(NOTIF_SCHEDULER_QUEUE, opts);
    this.deadLetter = new Queue(NOTIF_DEAD_LETTER_QUEUE, {
      connection: this.redis,
      defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 1000 },
    });
    this.workers.push(
      this.worker(NOTIF_TRIGGER_QUEUE, async (job) => {
        if (this.handler) {
          await this.handler(job.name as NotifJobName, job.data);
        }
      }),
      this.worker(NOTIF_SCHEDULER_QUEUE, async () => {
        if (this.tick) await this.tick();
      }),
    );
    try {
      await this.scheduler.upsertJobScheduler(
        'notif-tick',
        { every: NOTIF_TICK_MS },
        {
          name: 'tick',
          data: {},
          opts: { removeOnComplete: 100, removeOnFail: 100 },
        },
      );
    } catch (err) {
      this.logger.error(`notif tick scheduler: ${String(err)}`);
    }
  }

  setHandler(handler: Handler): void {
    this.handler = handler;
  }

  setTickHandler(tick: TickHandler): void {
    this.tick = tick;
  }

  /** Enqueues a send; `jobId` dedupes while the job is still queued. */
  async add(
    name: NotifJobName,
    data: unknown,
    opts: { jobId?: string; delayMs?: number } = {},
  ): Promise<void> {
    await this.trigger?.add(name, data, {
      jobId: opts.jobId,
      delay: opts.delayMs && opts.delayMs > 0 ? opts.delayMs : undefined,
    });
  }

  async deadLetterAdd(data: unknown): Promise<void> {
    try {
      await this.deadLetter?.add('dead', data);
    } catch (err) {
      this.logger.error(`notif dead-letter add: ${String(err)}`);
    }
  }

  async counts(): Promise<{ waiting: number; delayed: number; dead: number }> {
    const [t, d] = await Promise.all([
      this.trigger?.getJobCounts('waiting', 'delayed'),
      this.deadLetter?.getJobCounts('waiting', 'completed'),
    ]);
    return {
      waiting: t?.waiting ?? 0,
      delayed: t?.delayed ?? 0,
      dead: (d?.waiting ?? 0) + (d?.completed ?? 0),
    };
  }

  private worker(name: string, run: (job: Job) => Promise<void>): Worker {
    const worker = new Worker(name, run, { connection: this.redis });
    worker.on('failed', (job, error) => {
      this.logger.warn(`${name} job ${job?.id} failed: ${String(error)}`);
    });
    worker.on('error', (error) => {
      if (worker.closing) return;
      this.logger.error(`${name} worker error: ${String(error)}`);
    });
    return worker;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(
      [...this.workers, this.trigger, this.scheduler, this.deadLetter].map(
        async (q) => {
          try {
            await q?.close();
          } catch (err) {
            this.logger.warn(`notif queue close: ${String(err)}`);
          }
        },
      ),
    );
  }
}
