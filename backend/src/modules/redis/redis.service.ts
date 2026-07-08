import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { REDIS_CLIENT } from './redis.constant';
import Redis from 'ioredis';
import { SocketGateway } from '@/common/gateway/socket.gateway';
import { UnderMaintenanceDoc } from './types/redis.type';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private subscriber: Redis;
  private umInteralId?: NodeJS.Timeout;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
  ) {
    this.subscriber = new Redis({
      host: process.env.REDIS_HOST!,
      port: parseInt(process.env.REDIS_PORT!),
      username: process.env.REDIS_USERNAME,
      password: process.env.REDIS_PASSWORD,
      keyPrefix: 'driftgame:',
      lazyConnect: true,
      maxRetriesPerRequest: null,
    });

    this.subscriber.on('connect', async () => {
      console.log('Redis subscriber connected');
    });

    this.subscriber.on('close', () =>
      console.log('Redis subscriber connection closed!'),
    );

    this.subscriber.on('error', (error) =>
      console.log('Redis subscriber error', error),
    );
  }

  async onModuleInit() {
    // console.log('Redis client initialized (lazy connect)!');

    const InMaintainance = await this.redis.smembers(`undermaintainance:list`);
    console.log('InMaintainance: ', InMaintainance);

    await this.subscribe('under-maintenance:changed');

    this.subscriber.on('message', async (channel: string, message: any) => {
      console.log('Redis Publish Message: ', channel, message);

      if (channel === 'under-maintenance:changed') {
        const payload = JSON.parse(message) as UnderMaintenanceDoc;
        payload.isBroadcatedOnce = true;

        if (!this.socketGateway.server) {
          throw new InternalServerErrorException('Socket server do not found!');
        }

        this.socketGateway.server.emit(
          'undermaintainance:status',
          JSON.stringify(payload),
        );

        await this.redis.hset(
          `undermaintainance:version:${payload.clientBuildVersion}`,
          'isBroadcatedOnce',
          'true',
        );
      }
    });
  }

  onModuleDestroy() {
    console.log('Redis subscriber desconnected!!');
    if (this.umInteralId) clearInterval(this.umInteralId);
  }

  gerSubscriber() {
    return this.subscriber;
  }

  async subscribe(channel: string) {
    return await this.subscriber.subscribe(channel);
  }

  async unsubscribe(channel: string) {
    return await this.subscriber.unsubscribe(channel);
  }

  async get(key: string) {
    if (!key || !key.length) return null;

    return await this.redis.get(key);
  }

  async set(key: string, data: any, ttl?: number) {
    if (!key || !data) return null;

    return await this.redis.set(
      key,
      JSON.stringify(data),
      'EX',
      ttl ?? 4 * 60 * 60,
    );
  }

  async del(key: string) {
    if (!key) return null;

    return await this.redis.del(key);
  }

  async delPattern(pattern: string): Promise<void> {
    const prefix = 'driftgame:';

    const stream = this.redis.scanStream({
      match: prefix + pattern,
      count: 100,
    });

    for await (const keys of stream) {
      // console.log('Keys: ', keys);
      if (!keys.length) continue;

      const cleanKeys = keys.map((key: string) =>
        key.startsWith(prefix) ? key.slice(prefix.length) : key,
      );

      const deleted = await this.redis.unlink(...cleanKeys);

      // console.log('deleted: ', deleted);
    }
  }

  async hget(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.hget(key, arg);
  }

  async hgetall(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.hgetall(key, arg);
  }

  async hset(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.hset(key, arg);
  }

  async hdel(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.hdel(key, arg);
  }

  async pexpire(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.pexpire(key, arg);
  }
}
