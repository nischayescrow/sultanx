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

  /** SET NX PX mutex, same semantics as DriftGame's RedisService.tryLock. */
  async tryLock(key: string, token: string, ttlMs: number): Promise<boolean> {
    if (!key || !token || ttlMs <= 0) return false;

    const result = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
    return result === 'OK';
  }

  /** Releases the mutex only if `token` still owns it (compare-and-del). */
  async unlock(key: string, token: string): Promise<boolean> {
    if (!key || !token) return false;

    const released = await this.redis.eval(
      `if redis.call("get", KEYS[1]) == ARGV[1] then
         return redis.call("del", KEYS[1])
       else
         return 0
       end`,
      1,
      key,
      token,
    );
    return Number(released) > 0;
  }

  async del(key: string) {
    if (!key) return null;

    return await this.redis.del(key);
  }

  /** INCR with a TTL set on the first hit (attempt counters). */
  async incrWithTtl(key: string, ttlMs: number): Promise<number> {
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.pexpire(key, ttlMs);
    return count;
  }

  /**
   * Explicit DEL of known en/ar derived caches — avoids SCAN (delPattern).
   * Matches user-backend RedisService.delLangKeys for shared key layout.
   */
  async delLangKeys(keyPrefix: string): Promise<void> {
    if (!keyPrefix) return;

    await Promise.all([
      this.del(`${keyPrefix}:lang:en`),
      this.del(`${keyPrefix}:lang:ar`),
    ]);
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

  async sadd(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.sadd(key, arg);
  }

  async srem(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.srem(key, arg);
  }

  async sismember(key: string, ...arg: any) {
    if (!key || !key.length) return null;

    return await this.redis.sismember(key, arg);
  }

  async publish(channel: string, ...arg: any) {
    if (!channel || !channel.length) return null;

    return await this.redis.publish(channel, arg);
  }

  /** Publishes `message` exactly as given (e.g. a JSON string another app parses). */
  async publishRaw(channel: string, message: string) {
    if (!channel) return null;

    return await this.redis.publish(channel, message);
  }
}
