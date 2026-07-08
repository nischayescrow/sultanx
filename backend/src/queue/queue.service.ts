import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';
import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { JobName, QueueName } from './queue.constants';

@Injectable()
export class QueueService {
  private queues = new Map<string, Queue>();

  constructor(
    @Inject(BULLMQ_REDIS)
    private readonly redisClient: Redis,
  ) {}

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

  async addJob(
    queueName: QueueName,
    jobName: JobName,
    data: any,
    options: Record<string, any> = {},
  ) {
    const queue = this.registerQueue(queueName);

    return queue.add(jobName, data, options);
  }
}
