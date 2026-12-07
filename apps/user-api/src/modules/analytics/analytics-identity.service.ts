import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { mapUtmSource } from '@/modules/config/keys/analytics-attribution.schema';
import { User, type DevicePlatform } from '@/modules/user/schemas/user.schema';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';
import type { UaSource } from './schemas/analytics-user.schema';

/** What the GA4 sink needs to send one Captain's events. */
export interface AnalyticsIdentity {
  appInstanceId: string;
  platform: DevicePlatform;
  uaSource: UaSource | null;
  /** User property `ab_group`: "EX-031:B,EX-036:A" (EV-039 exposures). */
  abGroup: string | null;
  /**
   * User property `is_test_account` (Analytics #34): `users.isTestAccount`,
   * set by an Admin on ADM-17b (M26d). GA4 data is filtered on it; the A/B
   * exposure report (ADM-33/35) leaves test accounts out server-side.
   */
  isTestAccount: boolean;
}

/** GA4 caps a user property value at 36 characters. */
export const GA4_USER_PROP_MAX = 36;

/**
 * `ab_group` from the exposures (oldest first): `EXP:VARIANT` joined by
 * commas; when longer than GA4 allows, the newest that fit are kept.
 */
export function abGroupOf(
  exposures: readonly { expId: string; variant: string }[] | undefined,
): string | null {
  const parts: string[] = [];
  let len = 0;
  for (const e of [...(exposures ?? [])].reverse()) {
    const p = `${e.expId}:${e.variant}`;
    const next = len + p.length + (parts.length ? 1 : 0);
    if (next > GA4_USER_PROP_MAX) break;
    parts.unshift(p);
    len = next;
  }
  return parts.length ? parts.join(',') : null;
}

export interface AnalyticsClientReport {
  app_instance_id: string;
  platform: DevicePlatform;
  ua_source?: UaSource;
  /**
   * Raw Play referrer value; mapped to `ua_source` (unknown → organic,
   * blank = not sent).
   */
  utm_source?: string;
}

export interface AnalyticsClientReportResult {
  /** The stored install attribution (the first value ever reported). */
  ua_source: UaSource | null;
  /** True only on the report that set it. */
  ua_source_set: boolean;
}

/**
 * Identity cache life. Also bounds how long a changed `isTestAccount` flag
 * takes to reach `is_test_account` (Nischay review #5).
 */
export const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 10_000;

/**
 * M25: the GA4 instance ID per Captain (Nischay Q9: the client sends it with
 * the platform at login / session start; the newest install wins) and the
 * set-once `ua_source`. Lookups are cached briefly for the GA4 sink.
 */
@Injectable()
export class AnalyticsIdentityService {
  private readonly logger = new Logger(AnalyticsIdentityService.name);
  private readonly cache = new Map<
    string,
    { at: number; value: AnalyticsIdentity | null }
  >();

  constructor(
    private readonly repo: AnalyticsUserRepository,
    private readonly clock: ClockService,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly config: RemoteConfigService,
  ) {}

  /**
   * `ua_source` of a report: the mapped raw referrer, else the sent value.
   * A blank `utm_source` counts as not sent (Nischay review #4): it must not
   * lock the set-once `ua_source` to organic.
   */
  private async uaSourceOf(
    body: AnalyticsClientReport,
  ): Promise<UaSource | null> {
    if (body.utm_source !== undefined && body.utm_source.trim() !== '') {
      // Maulik §71.3: an unknown or malformed source (e.g. a creator code
      // over 28 chars) is organic and logged: the referrer value only, no
      // user id.
      return mapUtmSource(
        body.utm_source,
        await this.config.get('analytics_attribution'),
        (v) =>
          this.logger.warn(
            `utm_source not a ua_source, counted as organic: "${v
              .replace(/[^\x20-\x7e]/g, '?')
              .slice(0, 64)}"`,
          ),
      );
    }
    return body.ua_source ?? null;
  }

  async report(
    userId: string,
    body: AnalyticsClientReport,
  ): Promise<AnalyticsClientReportResult> {
    const uaSource = await this.uaSourceOf(body);
    const before = await this.repo.report(userId, {
      appInstanceId: body.app_instance_id,
      platform: body.platform,
      uaSource,
      at: this.clock.now(),
    });
    this.cache.delete(userId);
    const stored = before?.uaSource ?? null;
    return stored
      ? { ua_source: stored, ua_source_set: false }
      : { ua_source: uaSource, ua_source_set: uaSource !== null };
  }

  /** The newest install's instance ID, or null before the client sent one. */
  async lookup(userId: string): Promise<AnalyticsIdentity | null> {
    const now = Date.now();
    const hit = this.cache.get(userId);
    if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;

    const row = await this.repo.find(userId);
    const newest = row?.instances?.[0];
    const value: AnalyticsIdentity | null = newest
      ? {
          appInstanceId: newest.appInstanceId,
          platform: newest.platform,
          uaSource: row?.uaSource ?? null,
          abGroup: abGroupOf(row?.exposures),
          isTestAccount: await this.testFlag(userId),
        }
      : null;
    if (this.cache.size >= CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(userId, { at: now, value });
    return value;
  }

  /** Drops the cached identity (a new exposure changes `ab_group`). */
  forget(userId: string): void {
    this.cache.delete(userId);
  }

  /** Analytics #34: the M26d test-account flag (false when absent). */
  private async testFlag(userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const u = await this.users
      .findById(userId, { isTestAccount: 1 })
      .lean<{ isTestAccount?: boolean }>();
    return u?.isTestAccount === true;
  }

  /** Account deletion (`analytics` purge step). */
  async deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    this.cache.delete(userId);
    return this.repo.deleteByUserId(userId);
  }
}
