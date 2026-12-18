import {
  forwardRef,
  Global,
  Inject,
  Module,
  OnApplicationShutdown,
  Provider,
} from '@nestjs/common';
import { RedisService } from './redis.service';
import Redis from 'ioredis';
import { BULLMQ_REDIS, REDIS_CLIENT } from './redis.constant';
import { closeRedisClient } from './redis-close.util';
import { safeConnError } from '@/common/logging/safe-conn-error';
import { SocketModule } from '../socket/socket.module';

const redisClientFactory: Provider<Redis> = {
  provide: REDIS_CLIENT,
  useFactory: () => {
    const client = new Redis({
      host: process.env.REDIS_HOST!,
      port: parseInt(process.env.REDIS_PORT!),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      keyPrefix: 'driftgame:',
    });

    client.on('connect', () => console.log('Connected Redis'));
    // BF84: never the whole error (its AUTH command holds the password).
    client.on('error', (err) =>
      console.log('Redis client error: ', safeConnError(err)),
    );

    return client;
  },
};

const bullRedisProvider: Provider<Redis> = {
  provide: BULLMQ_REDIS,
  useFactory: () => {
    const client = new Redis({
      host: process.env.REDIS_HOST!,
      port: parseInt(process.env.REDIS_PORT!),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      maxRetriesPerRequest: null,
    });

    client.on('connect', () => console.log('Connected BullMQ Redis'));
    client.on('error', (err) =>
      console.log('BullMQ Redis client error: ', safeConnError(err)),
    );

    return client;
  },
};

@Global()
@Module({
  imports: [forwardRef(() => SocketModule)],
  providers: [redisClientFactory, bullRedisProvider, RedisService],
  exports: [REDIS_CLIENT, BULLMQ_REDIS, RedisService],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(BULLMQ_REDIS) private readonly bullRedis: Redis,
  ) {}

  /**
   * Quits the shared clients after every onModuleDestroy has run, so queues
   * and workers (which treat BULLMQ_REDIS as shared and never close it) are
   * done with them first.
   */
  async onApplicationShutdown() {
    await Promise.all([
      closeRedisClient(this.redis),
      closeRedisClient(this.bullRedis),
    ]);
  }
}
