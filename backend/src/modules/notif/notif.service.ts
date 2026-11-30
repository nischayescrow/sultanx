import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { isTimeZone } from '@/modules/config/keys/notif-guardrails.schema';
import { NOTIF_CATALOG } from './notif.catalog';
import type {
  DeliveryEventDto,
  RegisterTokenDto,
  SessionZoneDto,
  UpdatePreferencesDto,
} from './dto/notif.dto';
import { DeliveryEventRepository } from './repositories/delivery-event.repository';
import { DeviceTokenRepository } from './repositories/device-token.repository';
import {
  NotifProfileRepository,
  type NotifProfileRow,
} from './repositories/notif-profile.repository';
import { OptoutEventRepository } from './repositories/optout-event.repository';
import {
  SendLogRepository,
  type SendLogRow,
} from './repositories/send-log.repository';
import {
  allCategoriesOn,
  type CategoryFlags,
  NOTIF_CATEGORIES,
  NotifCategory,
  NotifPermission,
} from './types/notif.types';

const DAY = 24 * 60 * 60 * 1000;

/** One SET-07 row: the toggle and the last message that category sent (or would have). */
export interface CategoryPreferenceView {
  category: NotifCategory;
  enabled: boolean;
  example: {
    nt: string;
    title: string;
    body: string;
    /** null = the catalog example (nothing sent yet). */
    at: string | null;
  };
}

export interface PreferencesView {
  push_enabled: boolean;
  permission: NotifPermission;
  categories: CategoryPreferenceView[];
}

/**
 * Player side of push (Notifications API sheet): device tokens, session time
 * zone, SET-07 preferences (server-side, filtered before every send) and
 * delivery events.
 */
@Injectable()
export class NotifService {
  private readonly logger = new Logger(NotifService.name);

  constructor(
    private readonly tokens: DeviceTokenRepository,
    private readonly profiles: NotifProfileRepository,
    private readonly sendLog: SendLogRepository,
    private readonly events: DeliveryEventRepository,
    private readonly clock: ClockService,
    // BF34b NEW-16: push / category turn-offs feed the ADM-25 ticker.
    @Optional() private readonly optouts?: OptoutEventRepository,
  ) {}

  /** Multi-device: each token is one row; it moves to this account on re-login. */
  async registerToken(userId: string, dto: RegisterTokenDto): Promise<void> {
    const at = this.clock.now();
    await this.tokens.upsert({
      userId,
      token: dto.token,
      platform: dto.platform,
      appVersion: dto.app_version ?? null,
      at,
    });
    const set: Record<string, unknown> = {
      platform: dto.platform,
      ...this.zoneSet(dto, at),
    };
    // A token is only issued once the OS lets the app receive pushes.
    set.permission = dto.permission ?? NotifPermission.GRANTED;
    await this.profiles.patch(userId, set, at);
  }

  async unregisterToken(userId: string, token: string): Promise<boolean> {
    return (await this.tokens.deleteOwn(userId, token)) > 0;
  }

  /** Device zone captured at session start (Architecture "Timezone store"). */
  async captureZone(userId: string, zone: SessionZoneDto): Promise<void> {
    const at = this.clock.now();
    const set = this.zoneSet(zone, at);
    if (Object.keys(set).length === 0) return;
    try {
      await this.profiles.patch(userId, set, at);
    } catch (err) {
      // Best-effort: the session opens anyway; the fallback zone applies.
      this.logger.warn(`notif zone capture user=${userId}: ${String(err)}`);
    }
  }

  async preferences(userId: string): Promise<PreferencesView> {
    const [profile, last] = await Promise.all([
      this.profiles.findByUser(userId),
      this.sendLog.lastPerCategory(userId),
    ]);
    return this.view(profile, last);
  }

  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<PreferencesView> {
    const at = this.clock.now();
    const current = await this.profiles.findByUser(userId);
    const turnedOff: string[] = [];
    if (dto.push_enabled === false && current?.pushEnabled !== false) {
      turnedOff.push('push');
    }
    const set: Record<string, unknown> = {};
    if (dto.push_enabled !== undefined) set.pushEnabled = dto.push_enabled;
    if (dto.permission !== undefined) set.permission = dto.permission;
    if (dto.categories) {
      const categories: CategoryFlags = {
        ...allCategoriesOn(),
        ...(current?.categories ?? {}),
      };
      const changedAt = { ...(current?.categoriesChangedAt ?? {}) };
      for (const c of NOTIF_CATEGORIES) {
        const next = dto.categories[c];
        if (next === undefined || next === categories[c]) continue;
        if (!next) turnedOff.push(c);
        categories[c] = next;
        changedAt[c] = at;
      }
      set.categories = categories;
      set.categoriesChangedAt = changedAt;
    }
    const profile = await this.profiles.patch(userId, set, at);
    const last = await this.sendLog.lastPerCategory(userId);
    if (turnedOff.length) await this.recordOptouts(turnedOff, last, at);
    return this.view(profile, last);
  }

  /**
   * BF34b NEW-16: one ticker row per turn-off, with the last push the
   * Captain got in that category (any category for `push`). Best-effort:
   * the settings change never fails on it.
   */
  private async recordOptouts(
    scopes: string[],
    last: Partial<Record<NotifCategory, SendLogRow>>,
    at: Date,
  ): Promise<void> {
    if (!this.optouts) return;
    const newest = Object.values(last).reduce<SendLogRow | null>(
      (best, r) => (r && (!best || r.at > best.at) ? r : best),
      null,
    );
    try {
      await this.optouts.record(
        scopes.map((scope) => {
          const push =
            scope === 'push' ? newest : (last[scope as NotifCategory] ?? null);
          return {
            scope,
            at,
            lastCampaignId: push?.campaignId ?? null,
            lastNt: push?.nt ?? null,
            sincePushS: push
              ? Math.max(
                  0,
                  Math.round((at.getTime() - push.at.getTime()) / 1000),
                )
              : null,
          };
        }),
      );
    } catch (err) {
      this.logger.warn(`notif opt-out ticker: ${String(err)}`);
    }
  }

  /** Received / opened / dismissed / deeplink_landed for the caller's own push. */
  async recordEvent(userId: string, dto: DeliveryEventDto): Promise<boolean> {
    const row = await this.sendLog.findById(dto.send_id);
    if (!row || String(row.userId) !== userId) {
      throw new NotFoundException({ code: 'NOTIF_SEND_NOT_FOUND' });
    }
    if (row.isTest) return false;
    return this.events.record({
      sendId: row._id,
      userId: new Types.ObjectId(userId),
      campaignId: row.campaignId,
      variant: row.variant,
      event: dto.event,
      at: this.clock.now(),
    });
  }

  /** Account purge: tokens, preferences, send history (Compliance erasure). */
  async deleteByUserId(userId: string): Promise<number> {
    const counts = await Promise.all([
      this.tokens.deleteByUserId(userId),
      this.profiles.deleteByUserId(userId),
      this.sendLog.deleteByUserId(userId),
      this.events.deleteByUserId(userId),
    ]);
    return counts.reduce((a, b) => a + b, 0);
  }

  /** Data Model: stale tokens swept after 90 days unseen. */
  sweepStaleTokens(): Promise<number> {
    return this.tokens.deleteUnseenSince(
      new Date(this.clock.now().getTime() - 90 * DAY),
    );
  }

  private zoneSet(zone: SessionZoneDto, at: Date): Record<string, unknown> {
    const set: Record<string, unknown> = {};
    if (zone.tz_name && isTimeZone(zone.tz_name)) set.tzName = zone.tz_name;
    if (typeof zone.tz_offset_min === 'number') {
      set.tzOffsetMin = zone.tz_offset_min;
    }
    if (Object.keys(set).length) set.tzCapturedAt = at;
    return set;
  }

  private view(
    profile: NotifProfileRow | null,
    last: Awaited<ReturnType<SendLogRepository['lastPerCategory']>>,
  ): PreferencesView {
    const categories = { ...allCategoriesOn(), ...(profile?.categories ?? {}) };
    return {
      push_enabled: profile?.pushEnabled ?? true,
      permission: profile?.permission ?? NotifPermission.UNDETERMINED,
      categories: NOTIF_CATEGORIES.map((c) => {
        const row = last[c];
        return {
          category: c,
          enabled: categories[c],
          example: row
            ? {
                nt: row.nt,
                title: row.title ?? '',
                body: row.body ?? '',
                at: row.at.toISOString(),
              }
            : catalogExample(c),
        };
      }),
    };
  }
}

/**
 * Catalog example per category until something was sent: the first push type
 * of the category whose copy has no variables, else the first with copy.
 */
function catalogExample(c: NotifCategory): CategoryPreferenceView['example'] {
  const items = NOTIF_CATALOG.filter(
    (i) => i.category === c && i.variants.length > 0,
  );
  const plain = items.find((i) =>
    i.variants.some((v) => !/[{}]/.test(v.title + v.body)),
  );
  const item = plain ?? items[0];
  const v = plain
    ? plain.variants.find((x) => !/[{}]/.test(x.title + x.body))!
    : item?.variants[0];
  return {
    nt: item?.id ?? '',
    title: v?.title ?? '',
    body: v?.body ?? '',
    at: null,
  };
}
