import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';
import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { JobName, QueueName } from './queue.constants';
import { getPresenceReaperIntervalMs } from '../redis/presence.constants';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private queues = new Map<string, Queue>();

  constructor(
    @Inject(BULLMQ_REDIS)
    private readonly redisClient: Redis,
  ) {}

  /** Lazily create or return a BullMQ queue bound to the shared Redis connection. */
  registerQueue(name: string): Queue {
    if (!this.queues.has(name)) {
      this.queues.set(
        name,
        new Queue(name, {
          connection: this.redisClient,
        }),
      );
    }

    return this.queues.get(name) as Queue;
  }

  /** Enqueue a named job on a registered queue with optional BullMQ options. */
  async addJob(
    queueName: QueueName,
    jobName: JobName,
    data: any,
    options: Record<string, any> = {},
  ) {
    const queue = this.registerQueue(queueName);

    return queue.add(jobName, data, options);
  }

  /** Register repeating job that sweeps expired Redis presence leases/grace windows. */
  async ensurePresenceReaperScheduler(): Promise<void> {
    const queue = this.registerQueue(QueueName.PRESENCE_REAPER);
    const everyMs = getPresenceReaperIntervalMs();

    await queue.upsertJobScheduler(
      'presence-deadline-sweep',
      { every: everyMs },
      {
        name: JobName.SWEEP_PRESENCE_DEADLINES,
        data: {},
        opts: {
          removeOnComplete: 100,
          removeOnFail: 100,
        },
      },
    );
  }

  /** Close all BullMQ queue handles on application shutdown. */
  async onModuleDestroy() {
    await Promise.all(
      [...this.queues.values()].map(async (queue) => {
        try {
          await queue.close();
        } catch (error) {
          console.log('Failed to close queue', error);
        }
      }),
    );
  }
}
