import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.constant';

@Injectable()
export class RedisService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async get(key: string) {
    if (!key || !key.length) return null;

    return await this.redis.get(key);
  }

  async set(key: string, data: any) {
    if (!key || !data) return null;

    return await this.redis.set(key, JSON.stringify(data), 'EX', 4 * 60 * 60);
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
      if (!keys.length) continue;

      const cleanKeys = keys.map((key: string) =>
        key.startsWith(prefix) ? key.slice(prefix.length) : key,
      );

      await this.redis.unlink(...cleanKeys);
    }
  }
}
