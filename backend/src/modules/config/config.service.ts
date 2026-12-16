import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type Redis from 'ioredis';
import { RedisService } from '@/modules/redis/redis.service';
import { REDIS_CLIENT } from '@/modules/redis/redis.constant';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { ClockService } from '@/modules/clock/clock.service';
import {
  CONFIG_KEYS,
  CONFIG_REGISTRY,
  ConfigKey,
  ConfigPayload,
  isConfigKey,
} from './keys/registry';
import {
  ConfigEntryRepository,
  type ConfigEntryRow,
} from './repositories/config-entry.repository';
import { ConfigSnapshotRepository } from './repositories/config-snapshot.repository';
import type { PinnedVersion } from './schemas/config-snapshot.schema';
import {
  ConfigActor,
  ConfigChangedMessage,
  ConfigPayloadStamp,
  ConfigSnapshotRef,
  ConfigTransitionGuard,
  ConfigVersion,
} from './types/config.types';

export const CONFIG_CHANGED_CHANNEL = 'config:changed';
/** Safety net if a pub/sub message is lost; activation also clears it at once. */
const MEMORY_TTL_MS = 60_000;
const REDIS_TTL_S = 300;
const redisKey = (key: ConfigKey) => `config:active:${key}`;

/**
 * ADM-06b (Maulik §101 #4): a Prosperity change's `market_review_ref` is
 * copied to the top of its audit rows (draft + activation) so ADM-39 shows
 * which Market Review approved it. The reason stays separate.
 */
function auditExtras(
  key: ConfigKey,
  payload: unknown,
): Record<string, unknown> {
  if (key !== 'prosperity') return {};
  const changes = (
    payload as { changes?: Array<{ market_review_ref?: string | null }> }
  ).changes;
  const ref = changes?.at(-1)?.market_review_ref;
  return ref ? { market_review_ref: ref } : {};
}

type ChangeListener = (message: ConfigChangedMessage) => void;

/**
 * Versioned remote config (Handoff D5, SB-R4–R9, LC-R12–R14).
 *
 * - Every key in `CONFIG_REGISTRY` has immutable versions in `config_entries`;
 *   exactly one is active. Writes are zod-validated and audited.
 * - Reads: memory → Redis → Mongo; activation clears both and publishes
 *   `config:changed` so every replica drops its copy.
 * - `snapshot()` pins the active versions for a match; `resolve()` reads a
 *   pinned version even after newer ones are activated.
 */
@Injectable()
export class RemoteConfigService implements OnModuleInit {
  private readonly logger = new Logger(RemoteConfigService.name);
  private readonly active = new Map<
    ConfigKey,
    { entry: ConfigVersion; loadedAt: number }
  >();
  private readonly versions = new Map<string, unknown>();
  private readonly snapshots = new Map<string, PinnedVersion[]>();
  private readonly guards = new Map<ConfigKey, ConfigTransitionGuard[]>();
  private readonly stamps = new Map<ConfigKey, ConfigPayloadStamp>();
  private readonly listeners = new Set<ChangeListener>();

  constructor(
    private readonly entries: ConfigEntryRepository,
    private readonly snapshotRepo: ConfigSnapshotRepository,
    private readonly redis: RedisService,
    @Inject(REDIS_CLIENT) private readonly redisClient: Redis,
    private readonly audit: AdminAuditService,
    private readonly clock: ClockService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.seedDefaults();
    await this.listenForChanges();
  }

  /** Active payload of a key. */
  async get<K extends ConfigKey>(key: K): Promise<ConfigPayload<K>> {
    return (await this.getActive(key)).payload;
  }

  /** Active version + payload; version 0 means the registry default (no entry yet). */
  async getActive<K extends ConfigKey>(
    key: K,
    opts: { fresh?: boolean } = {},
  ): Promise<ConfigVersion<K>> {
    const cached = this.active.get(key);
    if (!opts.fresh && cached && Date.now() - cached.loadedAt < MEMORY_TTL_MS) {
      return cached.entry as ConfigVersion<K>;
    }

    let entry = opts.fresh ? null : await this.readRedis(key);
    if (!entry) {
      const row = await this.entries.findActive(key);
      entry = row
        ? this.toVersion(key, row.version, row.payload)
        : this.defaultVersion(key);
      if (row) await this.writeRedis(entry);
    }
    this.active.set(key, { entry, loadedAt: Date.now() });
    return entry;
  }

  /** A specific immutable version (0 = registry default). */
  async getVersion<K extends ConfigKey>(
    key: K,
    version: number,
  ): Promise<ConfigVersion<K>> {
    if (version === 0) return this.defaultVersion(key);
    const cacheKey = `${key}@${version}`;
    if (this.versions.has(cacheKey)) {
      return {
        key,
        version,
        payload: this.versions.get(cacheKey) as ConfigPayload<K>,
      };
    }
    const row = await this.entries.findVersion(key, version);
    if (!row) {
      throw new NotFoundException(`Config ${key} v${version} not found`);
    }
    const entry = this.toVersion(key, version, row.payload);
    this.versions.set(cacheKey, entry.payload);
    return entry;
  }

  /** Validates a payload against the key's schema; 400 with the zod issues otherwise. */
  validate<K extends ConfigKey>(key: K, payload: unknown): ConfigPayload<K> {
    const result = CONFIG_REGISTRY[key].schema.safeParse(payload);
    if (!result.success) {
      throw new BadRequestException({
        message: `Invalid payload for config "${key}"`,
        code: 'CONFIG_INVALID',
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return result.data as ConfigPayload<K>;
  }

  /**
   * Schema + transition rules (e.g. the Prosperity step limit) against the
   * active payload, without writing anything (T35 validate).
   */
  async check<K extends ConfigKey>(
    key: K,
    payload: unknown,
  ): Promise<ConfigPayload<K>> {
    const at = this.clock.now();
    const current = await this.getActive(key, { fresh: true });
    const next = this.stamp(
      key,
      this.validate(key, payload),
      current.payload,
      at,
    );
    await this.runGuard(key, next, current.payload, at);
    return next;
  }

  /** Versions of a key, newest first, with their status and sign-off. */
  history(
    key: ConfigKey,
    page: { limit: number; skip: number },
  ): Promise<{ rows: ConfigEntryRow[]; total: number }> {
    return this.entries.history(key, page);
  }

  /** Drafts not activated yet, newest first. */
  drafts(key: ConfigKey): Promise<ConfigEntryRow[]> {
    return this.entries.findDrafts(key);
  }

  /** One stored version with its status and sign-off fields. */
  async entry(key: ConfigKey, version: number): Promise<ConfigEntryRow> {
    const row = await this.entries.findVersion(key, version);
    if (!row) {
      throw new NotFoundException(`Config ${key} v${version} not found`);
    }
    return row;
  }

  /** Records the LEAD sign-off on a version that is not active (audited). */
  async approve(
    key: ConfigKey,
    version: number,
    actor: ConfigActor = {},
  ): Promise<ConfigEntryRow> {
    const row = await this.entries.approve({
      key,
      version,
      approvedBy: actor.actorId ?? null,
      reason: actor.reason ?? null,
      at: this.clock.now(),
    });
    if (!row) {
      throw new NotFoundException(
        `Config ${key} v${version} not found or already active`,
      );
    }
    await this.audit.record(
      {
        target: `config:${key}@v${version}`,
        before: null,
        after: { status: row.status, version, approved: true },
        reason: actor.reason ?? null,
      },
      { actorId: actor.actorId ?? null },
    );
    return row;
  }

  /** Stores a new draft version (not live until `activate`). */
  async createDraft<K extends ConfigKey>(
    key: K,
    payload: unknown,
    actor: ConfigActor = {},
  ): Promise<ConfigVersion<K>> {
    const at = this.clock.now();
    const current = await this.getActive(key, { fresh: true });
    const next = this.stamp(
      key,
      this.validate(key, payload),
      current.payload,
      at,
    );
    await this.runGuard(key, next, current.payload, at);

    const row = await this.entries.insertDraft({
      key,
      payload: next,
      createdBy: actor.actorId,
      reason: actor.reason,
      baseVersion: current.version,
    });
    await this.audit.record(
      {
        target: `config:${key}@v${row.version}`,
        before: null,
        after: {
          status: 'draft',
          version: row.version,
          payload: next,
          ...auditExtras(key, next),
        },
        reason: actor.reason ?? null,
      },
      { actorId: actor.actorId ?? null },
    );
    return { key, version: row.version, payload: next };
  }

  /**
   * Makes a version live for new reads and new snapshots. Matches already
   * pinned to an older snapshot keep their version.
   */
  async activate<K extends ConfigKey>(
    key: K,
    version: number,
    actor: ConfigActor = {},
  ): Promise<ConfigVersion<K>> {
    const row = await this.entries.findVersion(key, version);
    if (!row) {
      throw new NotFoundException(`Config ${key} v${version} not found`);
    }
    const stored = this.validate(key, upgradeStored(key, row.payload));
    const current = await this.getActive(key, { fresh: true });
    if (current.version === version) {
      return { key, version, payload: stored };
    }
    const at = this.clock.now();
    // BF61 A2-I4: a stamp (the emergency Prosperity start) is set again at
    // go-live; the version then goes live with the stamped payload.
    const next = this.stamp(key, stored, current.payload, at);
    await this.runGuard(key, next, current.payload, at);
    const stamped = !isDeepStrictEqual(next, stored);

    const { previous } = await this.entries.activate({
      key,
      version,
      activatedBy: actor.actorId,
      reason: actor.reason,
      at,
      ...(stamped ? { payload: next } : {}),
    });
    if (stamped) this.versions.delete(`${key}@${version}`);

    await this.audit.record(
      {
        target: `config:${key}`,
        before: previous
          ? { version: previous.version, payload: previous.payload }
          : null,
        after: { version, payload: next, ...auditExtras(key, next) },
        reason: actor.reason ?? null,
      },
      { actorId: actor.actorId ?? null },
    );
    await this.changed({ key, version }, true);
    return { key, version, payload: next };
  }

  /** Pins the active version of every key; equal sets share one id. */
  async snapshot(): Promise<ConfigSnapshotRef> {
    const pinned = await Promise.all(
      CONFIG_KEYS.map(async (key) => ({
        key,
        version: (await this.getActive(key)).version,
      })),
    );
    const id = snapshotIdFor(pinned);
    if (!this.snapshots.has(id)) {
      await this.snapshotRepo.ensure(id, pinned);
      this.snapshots.set(id, pinned);
    }
    return {
      snapshot_id: id,
      versions: Object.fromEntries(pinned.map((p) => [p.key, p.version])),
    };
  }

  /**
   * Payload of `key` as pinned by a snapshot. Keys added after the snapshot
   * resolve to their first version.
   */
  async resolve<K extends ConfigKey>(
    snapshotId: string,
    key: K,
  ): Promise<ConfigPayload<K>> {
    let pinned = this.snapshots.get(snapshotId);
    if (!pinned) {
      pinned = (await this.snapshotRepo.find(snapshotId)) ?? undefined;
      if (!pinned) {
        throw new NotFoundException(`Config snapshot ${snapshotId} not found`);
      }
      this.snapshots.set(snapshotId, pinned);
    }
    const version = pinned.find((p) => p.key === key)?.version ?? 1;
    try {
      return (await this.getVersion(key, version)).payload;
    } catch (err) {
      if (err instanceof NotFoundException && version === 1) {
        return this.defaultVersion(key).payload;
      }
      throw err;
    }
  }

  /**
   * Extra activation rule for a key (e.g. Prosperity step limit). A key may
   * have several (M26: the A/B soft-launch rule and the freeze windows); they
   * run in the order registered.
   */
  registerGuard<K extends ConfigKey>(
    key: K,
    guard: ConfigTransitionGuard<K>,
  ): void {
    const list = this.guards.get(key) ?? [];
    list.push(guard);
    this.guards.set(key, list);
  }

  /**
   * Server-set fields of a key's payload, applied before the guards when a
   * draft is checked or saved and again when it goes live (BF61 A2-I4: the
   * start of an emergency Prosperity change is the save / go-live time, not
   * the time the admin form was opened). One per key.
   */
  registerStamp<K extends ConfigKey>(
    key: K,
    stamp: ConfigPayloadStamp<K>,
  ): void {
    this.stamps.set(key, stamp);
  }

  /** Called on every replica after a key changes; returns an unsubscribe fn. */
  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private stamp<K extends ConfigKey>(
    key: K,
    next: ConfigPayload<K>,
    current: ConfigPayload<K>,
    at: Date,
  ): ConfigPayload<K> {
    const stamp = this.stamps.get(key) as ConfigPayloadStamp<K> | undefined;
    return stamp ? stamp(next, current, at) : next;
  }

  private async runGuard<K extends ConfigKey>(
    key: K,
    next: ConfigPayload<K>,
    current: ConfigPayload<K>,
    at: Date = this.clock.now(),
  ): Promise<void> {
    for (const guard of this.guards.get(key) ?? []) {
      await guard(next, current, at);
    }
  }

  private toVersion<K extends ConfigKey>(
    key: K,
    version: number,
    payload: unknown,
  ): ConfigVersion<K> {
    const result = CONFIG_REGISTRY[key].schema.safeParse(
      upgradeStored(key, payload),
    );
    if (!result.success) {
      // Only a direct DB edit can get here; serve the registry default instead.
      this.logger.error(
        `CONFIG_PAYLOAD_INVALID key=${key} v=${version}: ${result.error.message}`,
      );
      return this.defaultVersion(key);
    }
    return { key, version, payload: result.data as ConfigPayload<K> };
  }

  private defaultVersion<K extends ConfigKey>(key: K): ConfigVersion<K> {
    return {
      key,
      version: 0,
      payload: structuredClone(
        CONFIG_REGISTRY[key].defaults,
      ) as ConfigPayload<K>,
    };
  }

  /** Writes version 1 from the registry for keys that have no entry yet. */
  private async seedDefaults(): Promise<void> {
    for (const key of CONFIG_KEYS) {
      try {
        if ((await this.entries.countForKey(key)) > 0) continue;
        const payload = this.validate(key, CONFIG_REGISTRY[key].defaults);
        if (await this.entries.insertSeed(key, payload, this.clock.now())) {
          await this.audit.record({
            target: `config:${key}`,
            before: null,
            after: { version: 1, payload },
            reason: 'seed: registry default',
          });
          this.logger.log(`Seeded config ${key} v1`);
        }
      } catch (err) {
        this.logger.error(`Config seed failed for ${key}: ${String(err)}`);
      }
    }
  }

  private async listenForChanges(): Promise<void> {
    try {
      await this.redis.subscribe(CONFIG_CHANGED_CHANNEL);
      this.redis
        .gerSubscriber()
        .on('message', (channel: string, message: string) => {
          if (channel !== CONFIG_CHANGED_CHANNEL) return;
          try {
            const parsed = JSON.parse(message) as ConfigChangedMessage;
            void this.changed(parsed, false);
          } catch {
            this.logger.warn(`Bad ${CONFIG_CHANGED_CHANNEL} message`);
          }
        });
    } catch (err) {
      this.logger.error(`Config pub/sub unavailable: ${String(err)}`);
    }
  }

  private async changed(
    message: ConfigChangedMessage,
    publish: boolean,
  ): Promise<void> {
    if (isConfigKey(message.key)) {
      this.active.delete(message.key);
    }
    if (publish && isConfigKey(message.key)) {
      try {
        await this.redis.del(redisKey(message.key));
        await this.redisClient.publish(
          CONFIG_CHANGED_CHANNEL,
          JSON.stringify(message),
        );
      } catch (err) {
        this.logger.error(`Config change publish failed: ${String(err)}`);
      }
    }
    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch (err) {
        this.logger.error(`Config change listener failed: ${String(err)}`);
      }
    }
  }

  private async readRedis<K extends ConfigKey>(
    key: K,
  ): Promise<ConfigVersion<K> | null> {
    try {
      const raw = await this.redis.get(redisKey(key));
      if (!raw) return null;
      const cached = JSON.parse(raw) as { version: number; payload: unknown };
      return this.toVersion(key, cached.version, cached.payload);
    } catch {
      return null;
    }
  }

  private async writeRedis(entry: ConfigVersion): Promise<void> {
    try {
      await this.redis.set(
        redisKey(entry.key),
        { version: entry.version, payload: entry.payload },
        REDIS_TTL_S,
      );
    } catch {
      // Cache only; Mongo stays the source of truth.
    }
  }
}

/** A stored payload in the key's current shape (registry `upgradeStored`). */
export function upgradeStored(key: ConfigKey, payload: unknown): unknown {
  const def = CONFIG_REGISTRY[key] as {
    upgradeStored?: (stored: unknown) => unknown;
  };
  return def.upgradeStored ? def.upgradeStored(payload) : payload;
}

/** Deterministic id for a set of pinned versions. */
export function snapshotIdFor(pinned: PinnedVersion[]): string {
  const canonical = [...pinned]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((p) => `${p.key}@${p.version}`)
    .join(',');
  return `cfg_${createHash('sha256').update(canonical).digest('hex').slice(0, 16)}`;
}
