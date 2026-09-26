import { Job, Worker } from 'bullmq';
import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { BULLMQ_REDIS } from '@/modules/redis/redis.constant';
import Redis from 'ioredis';
import { JobName, QueueName } from '../queue.constants';
import { QueueService } from '../queue.service';
import { SocketService } from '@/modules/socket/socket.service';

@Injectable()
export class PresenceReaperWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PresenceReaperWorker.name);
  private worker?: Worker;

  constructor(
    @Inject(BULLMQ_REDIS)
    private readonly redisClient: Redis,
    private readonly queueService: QueueService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
  ) {}

  /** Start presence reaper worker and ensure the periodic scheduler exists. */
  async onModuleInit() {
    await this.queueService.ensurePresenceReaperScheduler();

    this.worker = new Worker(
      QueueName.PRESENCE_REAPER,
      this.processJob.bind(this),
      {
        connection: this.redisClient,
      },
    );

    this.worker.on('failed', (job, error) => {
      this.logger.warn(
        `Presence reaper job failed id=${job?.id} name=${job?.name}: ${error}`,
      );
    });
  }

  /** Dispatch BullMQ jobs to SocketService presence deadline handling. */
  private async processJob(job: Job) {
    switch (job.name) {
      case JobName.SWEEP_PRESENCE_DEADLINES: {
        await this.socketService.processExpiredPresenceDeadlines();
        break;
      }
      default: {
        this.logger.warn(
          `Unknown presenceReaper job name=${job.name} id=${job.id}`,
        );
        throw new Error(`Unknown presenceReaper job: ${job.name}`);
      }
    }
  }

  /** Stop the presence reaper worker cleanly. */
  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
