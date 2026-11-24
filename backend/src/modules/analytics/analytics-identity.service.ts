import { Injectable } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import type { DevicePlatform } from '@/modules/user/schemas/user.schema';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';
import type { UaSource } from './schemas/analytics-user.schema';

/** What the GA4 sink needs to send one Captain's events. */
export interface AnalyticsIdentity {
  appInstanceId: string;
  platform: DevicePlatform;
  uaSource: UaSource | null;
}

export interface AnalyticsClientReport {
  app_instance_id: string;
  platform: DevicePlatform;
  ua_source?: UaSource;
}

export interface AnalyticsClientReportResult {
  /** The stored install attribution (the first value ever reported). */
  ua_source: UaSource | null;
  /** True only on the report that set it. */
  ua_source_set: boolean;
}

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 10_000;

/**
 * M25: the GA4 instance ID per Captain (Nischay Q9: the client sends it with
 * the platform at login / session start; the newest install wins) and the
 * set-once `ua_source`. Lookups are cached briefly for the GA4 sink.
 */
@Injectable()
export class AnalyticsIdentityService {
  private readonly cache = new Map<
    string,
    { at: number; value: AnalyticsIdentity | null }
  >();

  constructor(
    private readonly repo: AnalyticsUserRepository,
    private readonly clock: ClockService,
  ) {}

  async report(
    userId: string,
    body: AnalyticsClientReport,
  ): Promise<AnalyticsClientReportResult> {
    const uaSource = body.ua_source ?? null;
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
        }
      : null;
    if (this.cache.size >= CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(userId, { at: now, value });
    return value;
  }

  /** Account deletion (`analytics` purge step). */
  async deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    this.cache.delete(userId);
    return this.repo.deleteByUserId(userId);
  }
}
