import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '@/modules/audit/audit.service';
import { RedisService } from '@/modules/redis/redis.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import {
  CONFIG_KEYS,
  CONFIG_REGISTRY,
  ConfigKey,
  ConfigPayload,
  isConfigKey,
} from './driftgame/config/keys/registry';
import { checkAbTransition } from './guards/ab.guard';
import {
  checkProsperityTransition,
  nextSeasonStart,
} from './guards/prosperity.guard';
import {
  ConfigEntryRepository,
  ConfigEntryRow,
} from './repositories/config-entry.repository';
import {
  ConfigActor,
  ConfigChangedMessage,
  ConfigVersion,
} from './types/game-config.types';

export const CONFIG_CHANGED_CHANNEL = 'config:changed';
const redisKey = (key: ConfigKey) => `config:active:${key}`;
const HISTORY_LIMIT = 50;

/**
 * Keys DriftGame changes through its own services, which also push live
 * socket events to players (MaintenanceService, VersionPolicyService). The
 * admin shows them read-only until DriftGame reacts to `config:changed`
 * for them (docs/driftgame-handoff.md #10).
 */
const READ_ONLY_KEYS: ReadonlySet<ConfigKey> = new Set([
  'maintenance',
  'version_policy',
]);

export type StaffActor = ConfigActor & { role?: UserRole };

/**
 * Admin side of DriftGame's versioned remote config (`config_entries`).
 * Reproduces DriftGame RemoteConfigService's writes exactly:
 * validate (same zod schemas) → guard → draft → retire + activate → audit →
 * DEL `config:active:<key>` → PUBLISH `config:changed` {key, version}.
 */
@Injectable()
export class GameConfigService {
  private readonly logger = new Logger(GameConfigService.name);

  constructor(
    private readonly entries: ConfigEntryRepository,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly env: ConfigService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /** Every key with its active version and who may edit it. */
  async listKeys() {
    const active = await this.entries.activeVersions();
    return {
      data: CONFIG_KEYS.map((key) => {
        const row = active.get(key);
        return {
          key,
          description: CONFIG_REGISTRY[key].description,
          editors: this.editorsOf(key),
          readOnly: READ_ONLY_KEYS.has(key),
          activeVersion: row?.version ?? 0,
          activatedAt: row?.activatedAt ?? null,
        };
      }),
    };
  }

  /** Active payload plus version history (newest first). */
  async getKey(key: string) {
    const k = this.assertKey(key);
    const [active, rows] = await Promise.all([
      this.getActive(k),
      this.entries.listVersions(k, HISTORY_LIMIT),
    ]);
    return {
      data: {
        key: k,
        description: CONFIG_REGISTRY[k].description,
        editors: this.editorsOf(k),
        readOnly: READ_ONLY_KEYS.has(k),
        active,
        defaults: CONFIG_REGISTRY[k].defaults,
        versions: await this.toHistory(rows),
      },
    };
  }

  async getVersion(key: string, version: number) {
    const k = this.assertKey(key);
    if (version === 0) {
      return { data: { ...this.defaultVersion(k), status: 'default' } };
    }
    const row = await this.entries.findVersion(k, version);
    if (!row) throw new NotFoundException(`Config ${k} v${version} not found`);
    const [doc] = await this.toHistory([row]);
    return { data: { ...doc, payload: row.payload } };
  }

  /** Stores a new draft version (not live until activated). */
  async createDraft(key: string, payload: unknown, actor: StaffActor) {
    const k = this.assertWritable(key, actor.role);
    const next = this.validate(k, payload);
    const current = await this.getActive(k);
    await this.runGuard(k, next, current.payload);

    const row = await this.entries.insertDraft({
      key: k,
      payload: next,
      createdBy: actor.actorId,
      reason: actor.reason,
    });
    await this.audit.record({
      target: `config:${k}@v${row.version}`,
      before: null,
      after: { status: 'draft', version: row.version, payload: next },
      reason: actor.reason ?? null,
    });
    return {
      message: `Draft v${row.version} saved for ${k}`,
      data: { key: k, version: row.version, payload: next },
    };
  }

  /**
   * Makes a version live: a draft, or an older retired version (rollback).
   * Matches already pinned to an older snapshot keep their version.
   */
  async activate(key: string, version: number, actor: StaffActor) {
    const k = this.assertWritable(key, actor.role);
    const row = await this.entries.findVersion(k, version);
    if (!row) throw new NotFoundException(`Config ${k} v${version} not found`);
    const next = this.validate(k, row.payload);
    const current = await this.getActive(k);
    if (current.version === version) {
      return { message: `${k} v${version} is already live` };
    }
    await this.runGuard(k, next, current.payload);

    const { previous } = await this.entries.activate({
      key: k,
      version,
      activatedBy: actor.actorId,
      reason: actor.reason,
      at: new Date(),
    });

    await this.audit.record({
      target: `config:${k}`,
      before: previous
        ? { version: previous.version, payload: previous.payload }
        : null,
      after: { version, payload: next },
      reason: actor.reason ?? null,
    });
    await this.announce({ key: k, version });
    return { message: `${k} v${version} is live` };
  }

  /** Validates with DriftGame's zod schema; 400 with the issues otherwise. */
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
   * Active version straight from Mongo. A stored payload DriftGame would reject
   * is shown as-is with `invalid: true`, so staff can see and replace it
   * (DriftGame serves the default in that case).
   */
  async getActive<K extends ConfigKey>(
    key: K,
  ): Promise<ConfigVersion<K> & { invalid?: boolean }> {
    const row = await this.entries.findActive(key);
    if (!row) return this.defaultVersion(key);
    const result = CONFIG_REGISTRY[key].schema.safeParse(row.payload);
    if (!result.success) {
      return {
        key,
        version: row.version,
        payload: row.payload as ConfigPayload<K>,
        invalid: true,
      };
    }
    return {
      key,
      version: row.version,
      payload: result.data as ConfigPayload<K>,
    };
  }

  private async runGuard<K extends ConfigKey>(
    key: K,
    next: ConfigPayload<K>,
    current: ConfigPayload<K>,
  ): Promise<void> {
    const at = new Date();
    if (key === 'prosperity') {
      const calendar = await this.getActive('season_calendar');
      checkProsperityTransition(
        next as ConfigPayload<'prosperity'>,
        current as ConfigPayload<'prosperity'>,
        at,
        calendar.payload.first_month_key,
      );
    } else if (key === 'ab') {
      checkAbTransition(
        next as ConfigPayload<'ab'>,
        this.env.get<string>('SOFT_LAUNCH') === 'true',
      );
    }
  }

  /** Start of the next season, for the Prosperity editor. */
  async prosperityNextStart(): Promise<Date | null> {
    const calendar = await this.getActive('season_calendar');
    return nextSeasonStart(calendar.payload.first_month_key, new Date());
  }

  /** Drops DriftGame's cache and tells every DriftGame replica. */
  private async announce(message: ConfigChangedMessage): Promise<void> {
    try {
      await this.redis.del(redisKey(message.key as ConfigKey));
      await this.redis.publishRaw(
        CONFIG_CHANGED_CHANNEL,
        JSON.stringify(message),
      );
    } catch (err) {
      // DriftGame's Redis copy expires within 5 minutes anyway.
      this.logger.error(`Config change publish failed: ${String(err)}`);
    }
  }

  private editorsOf(key: ConfigKey): string[] {
    return [
      'ADMIN',
      ...CONFIG_REGISTRY[key].editors.map((role) => UserRole[role]),
    ];
  }

  private assertKey(key: string): ConfigKey {
    if (!isConfigKey(key)) {
      throw new NotFoundException(`Unknown config key "${key}"`);
    }
    return key;
  }

  private assertWritable(key: string, role?: UserRole): ConfigKey {
    const k = this.assertKey(key);
    if (READ_ONLY_KEYS.has(k)) {
      throw new ForbiddenException(
        `${k} is changed from DriftGame for now, so players get the live update`,
      );
    }
    const editors: readonly UserRole[] = CONFIG_REGISTRY[k].editors;
    if (role !== UserRole.ADMIN && (role == null || !editors.includes(role))) {
      throw new ForbiddenException(`Your role cannot edit ${k}`);
    }
    return k;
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

  private async toHistory(rows: ConfigEntryRow[]) {
    const ids = [
      ...new Set(
        rows.flatMap((r) =>
          [r.createdBy, r.activatedBy].map((id) => id && String(id)),
        ),
      ),
    ].filter((id): id is string => !!id);
    const briefs = ids.length ? await this.userService.findBriefByIds(ids) : [];
    const names = new Map(
      briefs.map((b) => [
        b.id,
        [b.firstName, b.lastName].filter(Boolean).join(' ') || b.playerId,
      ]),
    );
    const nameOf = (id: ConfigEntryRow['createdBy']) =>
      id ? (names.get(id.toHexString()) ?? 'Unknown') : null;
    return rows.map((row) => ({
      version: row.version,
      status: row.status,
      reason: row.reason,
      createdBy: nameOf(row.createdBy),
      createdAt: row.createdAt ?? null,
      activatedBy: nameOf(row.activatedBy),
      activatedAt: row.activatedAt,
      retiredAt: row.retiredAt,
    }));
  }
}
