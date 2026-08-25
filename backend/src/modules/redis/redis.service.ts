import {
  forwardRef,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { REDIS_CLIENT } from './redis.constant';
import Redis from 'ioredis';
import { SocketService } from '@/modules/socket/socket.service';
import { UnderMaintenanceDoc } from './types/redis.type';
import {
  getPresenceGraceMs,
  getPresenceLeaseTtlMs,
  parsePresenceDeadlineMember,
  PRESENCE_DEADLINES_KEY,
  PresenceDeadline,
  PresenceDeadlineKind,
  PresenceState,
  presenceDeadlineMember,
  presenceLeaseKey,
  presenceOwnerKey,
  RegisterPresenceResult,
} from './presence.constants';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private subscriber: Redis;
  private umInteralId?: NodeJS.Timeout;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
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

        this.socketService.broadcast(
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

  /** Batch GET; returns values in the same order as keys (null when missing). */
  async mget(keys: string[]): Promise<(string | null)[]> {
    if (!keys.length) return [];

    return await this.redis.mget(...keys);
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

  /** Batch SET via pipeline (same JSON + TTL semantics as `set`). */
  async setMany(
    entries: { key: string; data: unknown; ttl?: number }[],
  ): Promise<void> {
    if (!entries.length) return;

    const pipeline = this.redis.pipeline();
    const defaultTtl = 4 * 60 * 60;

    for (const entry of entries) {
      if (!entry.key || entry.data === undefined || entry.data === null) {
        continue;
      }

      pipeline.set(
        entry.key,
        JSON.stringify(entry.data),
        'EX',
        entry.ttl ?? defaultTtl,
      );
    }

    await pipeline.exec();
  }

  async del(key: string) {
    if (!key) return null;

    return await this.redis.del(key);
  }

  /** Explicit DEL of known en/ar derived caches — avoids SCAN (delPattern). */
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

  async incr(key: string): Promise<number> {
    return await this.redis.incr(key);
  }

  async exists(key: string): Promise<boolean> {
    if (!key) return false;
    return (await this.redis.exists(key)) === 1;
  }

  /**
   * Sliding window rate limit. Returns true when the caller is still under the limit.
   */
  async checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<boolean> {
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, windowSeconds);
    }
    return count <= limit;
  }

  async getPresenceOwner(
    userId: string,
  ): Promise<{ socketId: string; state: PresenceState } | null> {
    const values = await this.redis.hmget(
      presenceOwnerKey(userId),
      'socket_id',
      'state',
    );
    const [socketId, state] = values as Array<string | null>;
    if (
      !socketId ||
      (state !== PresenceState.ONLINE && state !== PresenceState.GRACE)
    ) {
      return null;
    }
    return { socketId, state };
  }

  async registerPresence(
    userId: string,
    socketId: string,
  ): Promise<RegisterPresenceResult> {
    const leaseTtlMs = getPresenceLeaseTtlMs();
    const now = Date.now();
    const leaseDeadline = now + leaseTtlMs;

    const result = (await this.redis.eval(
      `
        local previousSocketId = redis.call('HGET', KEYS[1], 'socket_id')
        local previousState = redis.call('HGET', KEYS[1], 'state')

        if previousSocketId and previousSocketId ~= false and previousSocketId ~= ARGV[1] then
          redis.call('ZREM', KEYS[3], ARGV[5] .. '|' .. previousSocketId .. '|lease')
          redis.call('ZREM', KEYS[3], ARGV[5] .. '|' .. previousSocketId .. '|grace')
        end

        redis.call(
          'HSET',
          KEYS[1],
          'socket_id', ARGV[1],
          'state', ARGV[6],
          'grace_until', '',
          'last_seen', ARGV[4]
        )
        redis.call('SET', KEYS[2], '1', 'PX', ARGV[2])
        redis.call('ZADD', KEYS[3], ARGV[3], ARGV[5] .. '|' .. ARGV[1] .. '|lease')
        redis.call('ZREM', KEYS[3], ARGV[5] .. '|' .. ARGV[1] .. '|grace')

        return { previousSocketId or '', previousState or '' }
      `,
      3,
      presenceOwnerKey(userId),
      presenceLeaseKey(userId, socketId),
      PRESENCE_DEADLINES_KEY,
      socketId,
      String(leaseTtlMs),
      String(leaseDeadline),
      new Date(now).toISOString(),
      userId,
      PresenceState.ONLINE,
    )) as [string, string];

    const previousSocketId = result?.[0] ? String(result[0]) : null;
    const previousStateRaw = result?.[1] ? String(result[1]) : null;
    const previousState =
      previousStateRaw === PresenceState.ONLINE ||
      previousStateRaw === PresenceState.GRACE
        ? previousStateRaw
        : null;

    if (previousSocketId && previousSocketId !== socketId) {
      await this.del(presenceLeaseKey(userId, previousSocketId));
    }

    return {
      previousSocketId,
      previousState,
      shouldAnnounceOnline: previousState === null,
    };
  }

  async refreshPresenceLease(
    userId: string,
    socketId: string,
  ): Promise<boolean> {
    const leaseTtlMs = getPresenceLeaseTtlMs();
    const leaseDeadline = Date.now() + leaseTtlMs;

    // Promote GRACE → ONLINE when the live socket refreshes.
    // Otherwise a late refresh after lease expiry permanently clears the
    // refresh timer and Redis stays offline while TCP is still connected.
    const refreshed = await this.redis.eval(
      `
        if redis.call('HGET', KEYS[1], 'socket_id') ~= ARGV[1] then
          return 0
        end

        local state = redis.call('HGET', KEYS[1], 'state')
        if state ~= ARGV[5] and state ~= ARGV[7] then
          return 0
        end

        redis.call('SET', KEYS[2], '1', 'PX', ARGV[2])
        redis.call(
          'HSET',
          KEYS[1],
          'state', ARGV[5],
          'grace_until', '',
          'last_seen', ARGV[4]
        )
        redis.call('ZADD', KEYS[3], ARGV[3], ARGV[6] .. '|' .. ARGV[1] .. '|lease')
        redis.call('ZREM', KEYS[3], ARGV[6] .. '|' .. ARGV[1] .. '|grace')
        return 1
      `,
      3,
      presenceOwnerKey(userId),
      presenceLeaseKey(userId, socketId),
      PRESENCE_DEADLINES_KEY,
      socketId,
      String(leaseTtlMs),
      String(leaseDeadline),
      new Date().toISOString(),
      PresenceState.ONLINE,
      userId,
      PresenceState.GRACE,
    );

    return Number(refreshed) === 1;
  }

  async beginPresenceGrace(
    userId: string,
    socketId: string,
    graceMs = getPresenceGraceMs(),
  ): Promise<boolean> {
    const graceDeadline = Date.now() + graceMs;

    const started = await this.redis.eval(
      `
        if redis.call('HGET', KEYS[1], 'socket_id') ~= ARGV[1] then
          return 0
        end

        local state = redis.call('HGET', KEYS[1], 'state')
        if state == ARGV[5] then
          return 1
        end
        if state ~= ARGV[4] then
          return 0
        end

        redis.call(
          'HSET',
          KEYS[1],
          'state', ARGV[5],
          'grace_until', ARGV[2]
        )
        redis.call('DEL', KEYS[2])
        redis.call('ZREM', KEYS[3], ARGV[3] .. '|' .. ARGV[1] .. '|lease')
        redis.call('ZADD', KEYS[3], ARGV[2], ARGV[3] .. '|' .. ARGV[1] .. '|grace')
        return 1
      `,
      3,
      presenceOwnerKey(userId),
      presenceLeaseKey(userId, socketId),
      PRESENCE_DEADLINES_KEY,
      socketId,
      String(graceDeadline),
      userId,
      PresenceState.ONLINE,
      PresenceState.GRACE,
    );

    return Number(started) === 1;
  }

  async finalizePresenceOffline(
    userId: string,
    socketId: string,
  ): Promise<boolean> {
    const finalized = await this.redis.eval(
      `
        if redis.call('HGET', KEYS[1], 'socket_id') ~= ARGV[1] then
          return 0
        end

        redis.call('DEL', KEYS[1])
        redis.call('DEL', KEYS[2])
        redis.call('ZREM', KEYS[3], ARGV[2] .. '|' .. ARGV[1] .. '|lease')
        redis.call('ZREM', KEYS[3], ARGV[2] .. '|' .. ARGV[1] .. '|grace')
        return 1
      `,
      3,
      presenceOwnerKey(userId),
      presenceLeaseKey(userId, socketId),
      PRESENCE_DEADLINES_KEY,
      socketId,
      userId,
    );

    return Number(finalized) === 1;
  }

  async listDuePresenceDeadlines(limit = 100): Promise<PresenceDeadline[]> {
    const now = Date.now();
    const members = await this.redis.zrangebyscore(
      PRESENCE_DEADLINES_KEY,
      0,
      now,
      'LIMIT',
      0,
      limit,
    );

    return members
      .map((member) => parsePresenceDeadlineMember(String(member)))
      .filter((entry): entry is PresenceDeadline => entry !== null);
  }

  async removePresenceDeadline(
    userId: string,
    socketId: string,
    kind: PresenceDeadlineKind,
  ): Promise<void> {
    await this.redis.zrem(
      PRESENCE_DEADLINES_KEY,
      presenceDeadlineMember(userId, socketId, kind),
    );
  }

  async getConnectedUserIds(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return [];

    const pipeline = this.redis.pipeline();

    userIds.forEach((userId) => {
      pipeline.hmget(presenceOwnerKey(userId), 'socket_id', 'state');
    });

    const results = await pipeline.exec();

    return userIds.filter((_, index) => {
      const [error, values] = results?.[index] ?? [];
      if (error || !Array.isArray(values)) return false;

      const [socketId, state] = values as Array<string | null>;
      return (
        Boolean(socketId) &&
        (state === PresenceState.ONLINE || state === PresenceState.GRACE)
      );
    });
  }
}
