import {
  forwardRef,
  Inject,
  Injectable,
  OnApplicationShutdown,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { REDIS_CLIENT } from './redis.constant';
import { closeRedisClient } from './redis-close.util';
import { safeConnError } from '@/common/logging/safe-conn-error';
import Redis from 'ioredis';
import { SocketService } from '@/modules/socket/socket.service';
import { ClientConfigBroadcastPayload } from './types/redis.type';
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
export class RedisService
  implements OnModuleInit, OnModuleDestroy, OnApplicationShutdown
{
  private subscriber: Redis;
  private umInteralId?: NodeJS.Timeout;
  /** Default key TTL in seconds from CACHE_TTL (fallback 4h). */
  private readonly defaultCacheTtlSeconds: number;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
  ) {
    const parsed = Number(process.env.CACHE_TTL);
    this.defaultCacheTtlSeconds =
      Number.isFinite(parsed) && parsed > 0 ? parsed : 4 * 60 * 60;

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

    // BF84: never the whole error (its AUTH command holds the password).
    this.subscriber.on('error', (error) =>
      console.log('Redis subscriber error', safeConnError(error)),
    );
  }

  /** Subscribes to maintenance pub/sub and forwards payloads to connected sockets. */
  async onModuleInit() {
    // console.log('Redis client initialized (lazy connect)!');

    // const InMaintainance = await this.redis.smembers(`undermaintainance:list`);
    // console.log('InMaintainance: ', InMaintainance);

    await this.subscribe('under-maintenance:changed');

    this.subscriber.on('message', async (channel: string, message: any) => {
      console.log('Redis Publish Message: ', channel, message);

      if (channel === 'under-maintenance:changed') {
        const payload = JSON.parse(message) as ClientConfigBroadcastPayload;

        this.socketService.broadcast(
          'undermaintainance:status',
          JSON.stringify(payload),
        );
      }
    });
  }

  /** Cleans up subscriber-side timers on shutdown. */
  onModuleDestroy() {
    console.log('Redis subscriber desconnected!!');
    if (this.umInteralId) clearInterval(this.umInteralId);
  }

  /** Closes the dedicated pub/sub connection once every module is destroyed. */
  async onApplicationShutdown() {
    await closeRedisClient(this.subscriber);
  }

  /** Exposes the dedicated pub/sub Redis connection (keyPrefix driftgame:). */
  gerSubscriber() {
    return this.subscriber;
  }

  /** Subscribes the internal client to a Redis channel. */
  async subscribe(channel: string) {
    return await this.subscriber.subscribe(channel);
  }

  /** Unsubscribes the internal client from a Redis channel. */
  async unsubscribe(channel: string) {
    return await this.subscriber.unsubscribe(channel);
  }

  /** GET string value for a logical key (prefix applied by ioredis). */
  async get(key: string) {
    if (!key || !key.length) return null;

    return await this.redis.get(key);
  }

  /** Batch GET; returns values in the same order as keys (null when missing). */
  async mget(keys: string[]): Promise<(string | null)[]> {
    if (!keys.length) return [];

    return await this.redis.mget(...keys);
  }

  /** JSON-serializes value and SET with TTL defaulting to CACHE_TTL (seconds). */
  async set(key: string, data: any, ttl?: number) {
    if (!key || !data) return null;

    return await this.redis.set(
      key,
      JSON.stringify(data),
      'EX',
      ttl ?? this.defaultCacheTtlSeconds,
    );
  }

  /** Batch SET via pipeline (same JSON + TTL semantics as `set`). */
  async setMany(
    entries: { key: string; data: unknown; ttl?: number }[],
  ): Promise<void> {
    if (!entries.length) return;

    const pipeline = this.redis.pipeline();
    const defaultTtl = this.defaultCacheTtlSeconds;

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

  /** Deletes a single key when present. */
  async del(key: string) {
    if (!key) return null;

    return await this.redis.del(key);
  }

  /**
   * Returns the string value and deletes the key in one command.
   * Null when the key is already gone, so only one caller can claim it.
   */
  async getdel(key: string): Promise<string | null> {
    if (!key) return null;

    return await this.redis.getdel(key);
  }

  /**
   * Acquire a short-lived mutex (`SET key token PX ttl NX`).
   * Returns true when this caller owns the lock.
   */
  async tryLock(
    key: string,
    token: string,
    ttlMs: number,
  ): Promise<boolean> {
    if (!key || !token || ttlMs <= 0) return false;

    const result = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
    return result === 'OK';
  }

  /**
   * Release a mutex only if `token` still owns it (compare-and-del).
   * Safe when the lock TTL expired and another owner took over.
   */
  async unlock(key: string, token: string): Promise<boolean> {
    if (!key || !token) return false;

    // Lua: delete only when value matches token.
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

  /** Explicit DEL of known en/ar derived caches — avoids SCAN (delPattern). */
  async delLangKeys(keyPrefix: string): Promise<void> {
    if (!keyPrefix) return;

    await Promise.all([
      this.del(`${keyPrefix}:lang:en`),
      this.del(`${keyPrefix}:lang:ar`),
    ]);
  }

  /** SCAN + UNLINK keys matching pattern under the driftgame: prefix. */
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

  /** Hash field GET wrapper. */
  async hget(key: string, field: string) {
    if (!key || !field) return null;

    return await this.redis.hget(key, field);
  }

  /** Returns all fields for a Redis hash key (sessions, presence owner, etc.). */
  async hgetall(key: string) {
    if (!key) return null;

    return await this.redis.hgetall(key);
  }

  /** Hash multi-field SET used for session and presence updates. */
  async hset(key: string, ...arg: any[]) {
    if (!key) return null;

    // Callers pass either a field map object or classic (field, value, ...) pairs.
    if (
      arg.length === 1 &&
      typeof arg[0] === 'object' &&
      arg[0] !== null &&
      !Array.isArray(arg[0])
    ) {
      return await this.redis.hset(key, arg[0] as Record<string, unknown>);
    }

    return await this.redis.hset(key, ...arg);
  }

  /**
   * Hash SET plus TTL in one script, only while `field` still holds `expected`.
   * False, with nothing written, when the hash is gone or was replaced since
   * the caller read it. Values are stored the same way as {@link hset}.
   */
  async hsetIfField(
    key: string,
    field: string,
    expected: string,
    values: Record<string, string | number | Date>,
    ttlMs: number,
  ): Promise<boolean> {
    const pairs = Object.entries(values).flatMap(([name, value]) => [
      name,
      String(value),
    ]);
    if (!key || !field || !expected || !pairs.length || ttlMs <= 0) {
      return false;
    }

    const wrote = await this.redis.eval(
      `if redis.call("hget", KEYS[1], ARGV[1]) ~= ARGV[2] then
         return 0
       end
       redis.call("hset", KEYS[1], unpack(ARGV, 4))
       redis.call("pexpire", KEYS[1], ARGV[3])
       return 1`,
      1,
      key,
      field,
      expected,
      String(ttlMs),
      ...pairs,
    );

    return Number(wrote) === 1;
  }

  /**
   * DEL of a hash in one script, only while `field` still holds `expected`.
   * False, with nothing deleted, when it is gone or was replaced since.
   */
  async delIfField(
    key: string,
    field: string,
    expected: string,
  ): Promise<boolean> {
    if (!key || !field || !expected) return false;

    const deleted = await this.redis.eval(
      `if redis.call("hget", KEYS[1], ARGV[1]) ~= ARGV[2] then
         return 0
       end
       return redis.call("del", KEYS[1])`,
      1,
      key,
      field,
      expected,
    );

    return Number(deleted) === 1;
  }

  /** Removes one or more hash fields. */
  async hdel(key: string, ...arg: any[]) {
    if (!key || !arg.length) return null;

    return await this.redis.hdel(key, ...arg);
  }

  /** Sets hash/key expiry in milliseconds (session TTL). */
  async pexpire(key: string, ttlMs: number) {
    if (!key || ttlMs <= 0) return null;

    return await this.redis.pexpire(key, ttlMs);
  }

  /** Atomic INCR for counters and rate-limit buckets. */
  async incr(key: string): Promise<number> {
    return await this.redis.incr(key);
  }

  /**
   * Counts one attempt in one script: the first starts a `windowMs` window,
   * the `limit`-th switches the key to `cooldownMs`. Parallel callers each
   * use one attempt. Returns the count and the ms left on the key.
   */
  async countAttempt(
    key: string,
    windowMs: number,
    limit: number,
    cooldownMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    const [count, ttlMs] = (await this.redis.eval(
      `local n = redis.call("incr", KEYS[1])
       if n == 1 then redis.call("pexpire", KEYS[1], ARGV[1]) end
       if n == tonumber(ARGV[2]) then redis.call("pexpire", KEYS[1], ARGV[3]) end
       return {n, redis.call("pttl", KEYS[1])}`,
      1,
      key,
      String(windowMs),
      String(limit),
      String(cooldownMs),
    )) as [number, number];
    return { count: Number(count), ttlMs: Number(ttlMs) };
  }

  /** Ms left on a key: -2 when missing, -1 when it has no expiry. */
  async pttl(key: string): Promise<number> {
    return await this.redis.pttl(key);
  }

  /**
   * Bumps a version counter and deletes the cached value in one script.
   * A filler that read the old version can no longer write that value back.
   */
  async bumpVersionAndDelete(
    versionKey: string,
    dataKey: string,
  ): Promise<void> {
    if (!versionKey || !dataKey) return;

    await this.redis.eval(
      `redis.call("incr", KEYS[1])
       redis.call("del", KEYS[2])
       return 1`,
      2,
      versionKey,
      dataKey,
    );
  }

  /**
   * JSON-sets `dataKey` only when `versionKey` is still `expectedVersion`.
   * A missing version matches an empty expected value. Empty arrays are not stored.
   */
  async setJsonIfVersion(
    versionKey: string,
    expectedVersion: string,
    dataKey: string,
    data: unknown,
    ttl?: number,
  ): Promise<boolean> {
    if (!versionKey || !dataKey || data == null) return false;
    if (Array.isArray(data) && data.length === 0) return false;

    const ttlSeconds = ttl ?? this.defaultCacheTtlSeconds;
    const wrote = await this.redis.eval(
      `local current = redis.call("get", KEYS[1])
       local expected = ARGV[1]
       local matches = (current == expected) or (not current and expected == "")
       if matches then
         redis.call("set", KEYS[2], ARGV[2], "EX", tonumber(ARGV[3]))
         return 1
       end
       return 0`,
      2,
      versionKey,
      dataKey,
      expectedVersion ?? '',
      JSON.stringify(data),
      String(ttlSeconds),
    );

    return Number(wrote) === 1;
  }

  /** True when the key exists in Redis. */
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

  /** Reads which socket owns presence and whether state is ONLINE or GRACE. */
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

  /** Claims presence for a socket, superseding stale socket and scheduling lease ZSET. */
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

  /** Extends lease TTL and promotes GRACE back to ONLINE for the live socket. */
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

  /** Starts disconnect grace period before marking user offline in Redis. */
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

  /** Clears presence owner, lease, and deadline entries when socket fully leaves. */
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

  /** Returns lease/grace ZSET members whose score is at or past now (reaper input). */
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

  /** Drops a scheduled presence deadline after handling or cancel. */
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

  /** Filters user ids to those with ONLINE or GRACE presence in Redis. */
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
