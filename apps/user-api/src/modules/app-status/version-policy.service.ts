import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { dueMsv, withMsv } from '@/modules/config/app-status';
import {
  MSV_GRACE_DAYS,
  type VersionPolicyConfig,
} from '@/modules/config/keys/version-policy.schema';
import type { ConfigActor } from '@/modules/config/types/config.types';
import { RedisService } from '@/modules/redis/redis.service';
import { SocketService } from '@/modules/socket/socket.service';
import {
  CONFIG_CHANGED_EVENT,
  type ConfigChangedPayload,
} from './types/app-status.types';
import type {
  ReleaseBody,
  VersionPolicyPatchBody,
} from './dto/app-status-admin.schemas';

const AUTO_MSV_LOCK = 'version-policy:auto-msv';
const AUTO_MSV_LOCK_MS = 60_000;

/**
 * App version gates (MV-R6–R13, P8.2.3). One policy covers every build (the
 * integer versionCode shared by Android and iOS). Changes go through the
 * audited config path (`version_policy` key, T06).
 */
@Injectable()
export class VersionPolicyService {
  private readonly logger = new Logger(VersionPolicyService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
    @Inject(forwardRef(() => SocketService))
    private readonly socket: SocketService,
  ) {}

  async current(): Promise<{ version: number; payload: VersionPolicyConfig }> {
    const active = await this.config.getActive('version_policy', {
      fresh: true,
    });
    return { version: active.version, payload: active.payload };
  }

  /** Admin edit; raising `msv` blocks older builds at once (security/economy fix, MV-R10). */
  async update(
    patch: VersionPolicyPatchBody,
    actor: ConfigActor,
  ): Promise<VersionPolicyConfig> {
    const current = await this.config.get('version_policy');
    const next: VersionPolicyConfig = {
      ...current,
      msv: patch.msv === undefined ? current.msv : patch.msv,
      recommended:
        patch.recommended === undefined
          ? current.recommended
          : patch.recommended,
      latest: patch.latest === undefined ? current.latest : patch.latest,
      store_urls: {
        android:
          patch.store_urls?.android === undefined
            ? current.store_urls.android
            : patch.store_urls.android,
        ios:
          patch.store_urls?.ios === undefined
            ? current.store_urls.ios
            : patch.store_urls.ios,
      },
    };
    return this.save(next, actor);
  }

  /**
   * A build is live in the stores: it becomes `latest` and `recommended`
   * (soft nudge from now on) and the MSV after the 14-day grace (MV-R10).
   */
  async registerRelease(
    body: ReleaseBody,
    actor: ConfigActor,
  ): Promise<VersionPolicyConfig> {
    const current = await this.config.get('version_policy');
    if (current.releases.some((r) => r.build === body.build)) {
      throw new ConflictException(
        `Release ${body.build} is already registered`,
      );
    }
    if (current.msv !== null && body.build <= current.msv) {
      throw new ConflictException(
        `Release ${body.build} is not above the MSV ${current.msv}`,
      );
    }
    const releasedAt = body.released_at ?? this.clock.now().toISOString();
    const next: VersionPolicyConfig = {
      ...current,
      latest: Math.max(current.latest ?? 0, body.build),
      recommended: Math.max(current.recommended ?? 0, body.build),
      releases: [
        ...current.releases,
        { build: body.build, released_at: releasedAt },
      ],
    };
    return this.save(next, actor);
  }

  /**
   * Job (`app-status-task`): raises the MSV to the newest release whose
   * 14-day grace has passed. One replica runs it at a time; a no-op when
   * nothing is due. Returns the new MSV, or null.
   */
  async promoteDue(): Promise<number | null> {
    const token = randomUUID();
    if (!(await this.redis.tryLock(AUTO_MSV_LOCK, token, AUTO_MSV_LOCK_MS))) {
      return null;
    }
    try {
      const policy = await this.config.get('version_policy');
      const due = dueMsv(policy, this.clock.now());
      if (due === null) return null;
      const release = policy.releases.find((r) => r.build === due);
      const next = withMsv(policy, due);
      // Releases at or below the MSV are history; keep the list short.
      next.releases = next.releases.filter((r) => r.build >= due);
      await this.save(next, {
        actorId: null,
        reason: `auto-MSV: build ${due} (released ${release?.released_at}) passed the ${MSV_GRACE_DAYS}-day grace (MV-R10)`,
      });
      this.logger.log(`MSV raised to ${due} (14-day rule)`);
      return due;
    } finally {
      await this.redis.unlock(AUTO_MSV_LOCK, token);
    }
  }

  private async save(
    payload: VersionPolicyConfig,
    actor: ConfigActor,
  ): Promise<VersionPolicyConfig> {
    const draft = await this.config.createDraft(
      'version_policy',
      payload,
      actor,
    );
    await this.config.activate('version_policy', draft.version, actor);
    this.broadcast(draft.version);
    return draft.payload;
  }

  /** Push after the generic config API (T35) activated a version, e.g. a rollback. */
  async pushActivated(): Promise<void> {
    this.broadcast((await this.current()).version);
  }

  /**
   * Tells every client to refetch `GET /config/client?build=`: the update
   * gates are per build, so the push carries no verdict itself.
   */
  private broadcast(version: number): void {
    const payload: ConfigChangedPayload = {
      key: 'version_policy',
      version,
      server_time: this.clock.now().toISOString(),
    };
    try {
      this.socket.broadcast(CONFIG_CHANGED_EVENT, payload);
    } catch (err) {
      this.logger.warn(`config:changed broadcast failed: ${String(err)}`);
    }
  }
}
