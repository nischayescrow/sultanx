import { Injectable, Logger, Optional } from '@nestjs/common';
import { Types } from 'mongoose';
import { AnalyticsExposureService } from '@/modules/analytics/analytics-exposure.service';
import { ClockService } from '@/modules/clock/clock.service';
import { AbService } from '@/modules/config/ab.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { AB_HOLDOUT_VARIANT } from '@/modules/config/keys/ab.schema';
import { inRamadan } from '@/modules/config/keys/calendar-windows.schema';
import { DailyCalendarService } from '@/modules/daily-reward/daily-calendar.service';
import { MissionBoardService } from '@/modules/mission/mission-board.service';
import { MissionProgressStatus } from '@/modules/mission/types/mission.type';
import { findNt, priorityBand } from '@/modules/notif/notif.catalog';
import { NOTIF_FALLBACK_TZ, zoneOf } from '@/modules/notif/notif-policy';
import { deeplinkOf } from '@/modules/notif/notif-send.service';
import { NotifProfileRepository } from '@/modules/notif/repositories/notif-profile.repository';
import { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import { NotifSendersService } from '@/modules/notif-senders/notif-senders.service';
import {
  allCategoriesOn,
  FatigueState,
  SendOutcome,
  SuppressReason,
} from '@/modules/notif/types/notif.types';
import type { LocalFiredDto, LocalReportDto } from './local-notif.dto';
import {
  EX_NT001_COPY,
  EX_NT001_TIME,
  type LocalArm,
  type LocalPlanEntry,
  NT001_FALLBACK_VARIANT,
  NT_DAILY_REWARD,
  PLAN_HORIZON_DAYS,
  planLocal,
  TYPICAL_HOUR_DAYS,
} from './local-notif.plan';
import { LocalSessionRepository } from './local-session.repository';

const DAY = 24 * 60 * 60 * 1000;
/** A fired report older than this is ignored (send_log keeps 8 days of caps). */
const FIRED_MAX_AGE_DAYS = 8;
/** Device clocks drift: a fire time a little in the future still counts. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export interface LocalPlanEntryView {
  /** `<nt>:<day_key>`: the client's notification id seed. */
  id: string;
  nt: string;
  day_key: string;
  fire_at: string;
  expires_at: string;
  /** Android channel id = the notification category. */
  category: string;
  variant: string;
  title: string;
  body: string;
  deeplink: string;
  /** False: global holdout during EX-031 / 032; do not show, still report. */
  show: boolean;
  rc_day: boolean;
}

export interface LocalPlanView {
  server_time: string;
  zone: string;
  entries: LocalPlanEntryView[];
}

/** Weekday 1 (Monday) … 7 of a server day key. */
function calendarDayOfKey(dayKey: string): number {
  return ((new Date(`${dayKey}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

/**
 * NT-001 / NT-002 local notifications (BF17; Notifications › Triggers:
 * Source "Client (local)"). The server decides what and when; the client
 * schedules the plan at session end, drops it on the next open and reports
 * what it scheduled and what fired, which logs the send and the EX-031 /
 * EX-032 exposures (AB Testing #19).
 */
@Injectable()
export class LocalNotifService {
  private readonly logger = new Logger(LocalNotifService.name);

  constructor(
    private readonly profiles: NotifProfileRepository,
    private readonly sendLog: SendLogRepository,
    private readonly sessions: LocalSessionRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly ab: AbService,
    private readonly exposures: AnalyticsExposureService,
    private readonly daily: DailyCalendarService,
    @Optional() private readonly missions?: MissionBoardService,
    // BF25: NT-003 wins over NT-001 on the same day.
    @Optional() private readonly senders?: NotifSendersService,
  ) {}

  /**
   * The Captain's arm in an LY-05 test: its variant, `holdout` for the
   * global holdout while the test runs, or null (not running, ramp, paused,
   * registry unreadable: control, no exposure).
   */
  async armOf(userId: string, expId: string): Promise<LocalArm> {
    const a = await this.ab.experimentFor(userId, expId);
    if (a) return a.variant;
    return (await this.ab.holdoutFor(userId, expId))
      ? AB_HOLDOUT_VARIANT
      : null;
  }

  /** `GET /v1/notif/local/plan`. */
  async plan(userId: string): Promise<LocalPlanView> {
    const now = this.clock.now();
    const [
      profile,
      killSwitch,
      guardrails,
      windows,
      activity,
      recent,
      days,
      timeArm,
      copyArm,
    ] = await Promise.all([
      this.profiles.findByUser(userId),
      this.config.get('notif'),
      this.config.get('notif_guardrails'),
      this.config.get('calendar_windows'),
      this.sessions.activity(
        userId,
        new Date(now.getTime() - TYPICAL_HOUR_DAYS * DAY),
      ),
      this.sendLog.recentByUsers([userId], now),
      this.daily.upcomingDays(userId, PLAN_HORIZON_DAYS),
      this.armOf(userId, EX_NT001_TIME),
      this.armOf(userId, EX_NT001_COPY),
    ]);
    const zone = zoneOf(profile, NOTIF_FALLBACK_TZ);
    const nt003At = await this.nt003At(userId, zone);
    const input = {
      now,
      zone,
      guardrails,
      // SG-14: no country stored yet (inRamadan: empty geos = all).
      ramadan: inRamadan(windows, now),
      killSwitch,
      pushEnabled: profile?.pushEnabled ?? true,
      categories: { ...allCategoriesOn(), ...(profile?.categories ?? {}) },
      fatigued:
        profile?.fatigue === FatigueState.THROTTLED &&
        (!profile.fatigueUntil || profile.fatigueUntil > now),
      sessionStarts: activity.starts,
      lastSeenAt: activity.lastSeenAt ?? now,
      history: recent.get(userId) ?? [],
      days,
      dailyMissionsDoneToday: false,
      timeArm,
      copyArm,
      nt003At,
    };
    let { entries } = planLocal(input);
    // Today's NT-002 only: read the board when it is still to come.
    const todayKey = days[0]?.dayKey;
    if (
      entries.some((e) => e.nt !== NT_DAILY_REWARD && e.dayKey === todayKey) &&
      (await this.dailyMissionsDone(userId))
    ) {
      ({ entries } = planLocal({ ...input, dailyMissionsDoneToday: true }));
    }
    return {
      server_time: now.toISOString(),
      zone,
      entries: entries.map(view),
    };
  }

  /**
   * `POST /v1/notif/local/report`. Idempotent: the send is logged once per
   * Captain + NT + day (send_log key) and each exposure once per Captain
   * (EV-039 once-rule).
   * - scheduled NT-001 → EX-031 exposure (the first day NT-001 is scheduled,
   *   A or B time; the holdout too).
   * - fired → a send_log row (sent, or a holdout suppression) and, for
   *   NT-001 on an RC day, the EX-032 exposure (the first NT-001 sent on an
   *   RC day, recorded on the next open).
   */
  async report(
    userId: string,
    dto: LocalReportDto,
  ): Promise<{ scheduled: number; fired: number }> {
    const now = this.clock.now();
    let scheduled = 0;
    let fired = 0;
    const needArms = [...(dto.scheduled ?? []), ...(dto.fired ?? [])].some(
      (e) => e.nt === NT_DAILY_REWARD,
    );
    const [timeArm, copyArm] = needArms
      ? await Promise.all([
          this.armOf(userId, EX_NT001_TIME),
          this.armOf(userId, EX_NT001_COPY),
        ])
      : [null, null];

    if ((dto.scheduled ?? []).some((e) => e.nt === NT_DAILY_REWARD)) {
      scheduled++;
      if (timeArm) {
        await this.exposures.exposeOnce(userId, EX_NT001_TIME, timeArm);
      }
    }

    const config = (dto.fired ?? []).length
      ? await this.config.get('daily_reward')
      : null;
    for (const f of dto.fired ?? []) {
      const at = new Date(f.fired_at);
      if (
        at.getTime() > now.getTime() + CLOCK_SKEW_MS ||
        at.getTime() < now.getTime() - FIRED_MAX_AGE_DAYS * DAY
      ) {
        continue;
      }
      const rcDay =
        f.nt === NT_DAILY_REWARD &&
        ((config?.days as Record<string, { rc: number } | undefined>)[
          `day${calendarDayOfKey(f.day_key)}`
        ]?.rc ?? 0) > 0;
      const holdout =
        f.nt === NT_DAILY_REWARD &&
        (timeArm === AB_HOLDOUT_VARIANT || copyArm === AB_HOLDOUT_VARIANT);
      if (await this.logFired(userId, f, at, rcDay, copyArm, holdout)) fired++;
      if (rcDay && copyArm) {
        await this.exposures.exposeOnce(userId, EX_NT001_COPY, copyArm);
      }
    }
    return { scheduled, fired };
  }

  /** One send_log row per Captain + NT + day; false when already logged. */
  private async logFired(
    userId: string,
    f: LocalFiredDto,
    at: Date,
    rcDay: boolean,
    copyArm: LocalArm,
    holdout: boolean,
  ): Promise<boolean> {
    const item = findNt(f.nt);
    if (!item) return false;
    const variant = holdout
      ? AB_HOLDOUT_VARIANT
      : f.nt !== NT_DAILY_REWARD
        ? (item.variants[0]?.variant ?? null)
        : !rcDay
          ? NT001_FALLBACK_VARIANT
          : copyArm === 'B'
            ? 'B'
            : 'A';
    const sendKey = `${userId}:${f.nt}:${f.day_key}`;
    const id = await this.sendLog.claim({
      userId: new Types.ObjectId(userId),
      nt: f.nt,
      variant,
      category: item.category,
      campaignId: null,
      templateId: null,
      triggerRef: f.day_key,
      sendKey,
      claimKey: sendKey,
      outcome: holdout ? SendOutcome.SUPPRESSED : SendOutcome.SENT,
      suppressReason: holdout ? SuppressReason.HOLDOUT : null,
      capExempt: false,
      priorityBand: priorityBand(f.nt),
      isTest: false,
      title: holdout ? null : (f.title ?? null),
      body: holdout ? null : (f.body ?? null),
      tokens: 0,
      delivered: holdout ? 0 : 1,
      errorCodes: [],
      attempts: 1,
      localMinute: null,
      deferredUntil: null,
      at,
    });
    return id !== null;
  }

  /** BF25: this week's NT-003 send time for the Captain; null on error. */
  private async nt003At(userId: string, zone: string): Promise<Date | null> {
    if (!this.senders) return null;
    try {
      return await this.senders.nt003DueAt(userId, zone);
    } catch (err) {
      this.logger.warn(`NT-003 check user=${userId}: ${String(err)}`);
      return null;
    }
  }

  /** All of today's daily missions done (NT-002 exclusion); false on error. */
  private async dailyMissionsDone(userId: string): Promise<boolean> {
    if (!this.missions) return false;
    try {
      const board = await this.missions.getBoard(userId);
      return (
        board.daily.length > 0 &&
        board.daily.every(
          (m) =>
            m.status === MissionProgressStatus.COMPLETED ||
            m.status === MissionProgressStatus.CLAIMED,
        )
      );
    } catch (err) {
      this.logger.warn(`NT-002 mission check user=${userId}: ${String(err)}`);
      return false;
    }
  }
}

function view(e: LocalPlanEntry): LocalPlanEntryView {
  return {
    id: `${e.nt}:${e.dayKey}`,
    nt: e.nt,
    day_key: e.dayKey,
    fire_at: e.fireAt.toISOString(),
    expires_at: e.expiresAt.toISOString(),
    category: e.category,
    variant: e.variant,
    title: e.show ? e.title : '',
    body: e.show ? e.body : '',
    deeplink: deeplinkOf(e.deeplink),
    show: e.show,
    rc_day: e.rcDay,
  };
}
