import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { BattlePassDef } from '@/modules/config/keys/battle-passes.schema';
import {
  livePasses,
  placeholdersAllowed,
  tierReached,
} from '@/modules/battle-pass/battle-pass.rules';
import { itemView } from '@/modules/battle-pass/battle-pass.service';
import { InboxMessageType } from '@/modules/inbox/types/inbox.types';
import { missionRc } from '@/modules/mission/mission-board.rules';
import {
  computeSeasonMissionWindow,
  nextMissionResets,
} from '@/modules/mission/mission-window.util';
import {
  MissionDifficulty,
  MissionType,
} from '@/modules/mission/types/mission.type';
import { storeItem } from '@/modules/store/front/store-items';
import {
  NOTIF_FALLBACK_TZ,
  localClock,
  localInstant,
} from '@/modules/notif/notif-policy';
import { NotifSchedulerService } from '@/modules/notif/notif-scheduler.service';
import {
  NotifSendService,
  type SendRequest,
} from '@/modules/notif/notif-send.service';
import { NotifTriggerService } from '@/modules/notif/notif-trigger.service';
import { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import {
  NEVER,
  NT003_AUDIENCE_WEEKS,
  NT003_LAPSED_MS,
  NT007_IDLE_MS,
  NT007_MILESTONE_NAMES,
  NT007_SLOT,
  NT007_WINDOW_MS,
  NT028_WINDOW_MS,
  type WeeklyMission,
  nt003Due,
  nt003Target,
  nt003Window,
  nt007Milestone,
  nt028Eligible,
  nt028Target,
} from './notif-senders.rules';
import {
  NotifSendersRepository,
  type PassStateRow,
} from './notif-senders.repository';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A golive that matured longer ago than this is skipped (server was down). */
const NT022_LATE_MS = 6 * HOUR;
/** NT-022 audience "active 14d" and the push expiry "7d" (Triggers). */
const NT022_ACTIVE_MS = 14 * DAY;
const NT022_EXPIRES_MS = 7 * DAY;

/**
 * BF25 scheduler senders (Notifications › Triggers; QA gap 2026-11-26):
 * NT-003 Weekly Contracts expiring, NT-007 BP milestone within reach,
 * NT-022 Earned Edition release, NT-028 Grace week open. Each joins the
 * 15-minute notification tick (`NotifSchedulerService.addJob`) and uses its
 * local-time buckets, so a run is once per zone and key; the send service
 * applies the caps, quiet hours, opt-outs and dedupe.
 *
 * A leaf module: it reads the missions, Battle Pass and Earned Edition
 * state without the notif module importing them (no cycle).
 */
@Injectable()
export class NotifSendersService implements OnModuleInit {
  private readonly logger = new Logger(NotifSendersService.name);

  constructor(
    private readonly scheduler: NotifSchedulerService,
    private readonly send: NotifSendService,
    private readonly trigger: NotifTriggerService,
    private readonly repo: NotifSendersRepository,
    private readonly sendLog: SendLogRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
  ) {}

  onModuleInit(): void {
    this.scheduler.addJob('NT-003', () => this.weeklyContracts());
    this.scheduler.addJob('NT-007', () => this.milestoneInReach());
    this.scheduler.addJob('NT-022', () => this.earnedEditionRelease());
    this.scheduler.addJob('NT-028', () => this.graceOpen());
  }

  // ── NT-003 ──

  /** The season, the mission week, its reset and the weekly missions it needs. */
  private async contractsWeek(now: Date): Promise<{
    seasonId: number;
    week: number;
    reset: Date;
    weekly: WeeklyMission[];
  } | null> {
    const season = await this.repo.activeSeason();
    if (!season || season.startDate > now) return null;
    if (season.endDate && season.endDate <= now) return null;
    const cal = {
      startDate: season.startDate,
      totalWeeks: season.totalWeeks ?? 8,
    };
    const { currentWeek } = computeSeasonMissionWindow(cal, now);
    const reset = nextMissionResets(cal, now).weekly;
    const weeks = Array.from(
      { length: NT003_AUDIENCE_WEEKS + 1 },
      (_, i) => currentWeek - i,
    ).filter((w) => w >= 1);
    const weekly = await this.repo.weeklyMissions(season.seasonId, weeks);
    return { seasonId: season.seasonId, week: currentWeek, reset, weekly };
  }

  /**
   * NT-003 'Contracts expire tomorrow' (P0 Progression): 24 h before the
   * weekly reset, sent 10:00–21:00 local; >= 2 weekly contracts open;
   * Captains who finished a weekly in the recent weeks and opened the game in
   * the last 7 days. Expires at the reset.
   */
  async weeklyContracts(): Promise<void> {
    const now = this.clock.now();
    const w = await this.contractsWeek(now);
    if (!w) return;
    // Cheap exit outside the last ~36 h of the week (UTC+14 … UTC−12).
    if (now.getTime() < w.reset.getTime() - 48 * HOUR || now >= w.reset) {
      return;
    }
    const current = w.weekly.filter((m) => m.week === w.week);
    if (current.length < 2) return;
    const table = (await this.config.get('economy')).mission_rc_table;
    const ref = `contracts:${w.seasonId}:w${w.week}`;
    await this.scheduler.localBuckets(
      `nt003:${w.seasonId}:w${w.week}`,
      NOTIF_FALLBACK_TZ,
      (zone) => nt003Target(w.reset, zone),
      (zone) => nt003Window(w.reset, zone),
      (after, limit) => this.repo.progressPage(w.seasonId, after, limit),
      async (userIds) => {
        const [progress, opened] = await Promise.all([
          this.repo.weeklyProgress(w.seasonId, userIds),
          this.repo.lastOpened(userIds),
        ]);
        const reqs: SendRequest[] = [];
        for (const userId of userIds) {
          const seen = opened.get(userId)?.getTime() ?? 0;
          if (seen < now.getTime() - NT003_LAPSED_MS) continue;
          const open = nt003Due(w.weekly, w.week, progress.get(userId) ?? []);
          if (!open) continue;
          reqs.push({
            userId,
            nt: 'NT-003',
            variant: 'A',
            triggerRef: ref,
            vars: { n_left: open.length, rc_total: rcTotal(open, table) },
            expiresAt: w.reset.toISOString(),
          });
        }
        if (reqs.length) await this.send.sendMany(reqs);
      },
    );
  }

  /**
   * BF25 · the BF17 local plan's collision rule ("NT-003 wins"): when this
   * Captain gets NT-003 this week, its send time in `zone`; else null.
   */
  async nt003DueAt(userId: string, zone: string): Promise<Date | null> {
    const now = this.clock.now();
    const w = await this.contractsWeek(now);
    if (!w) return null;
    const at = nt003Target(w.reset, zone);
    if (at === NEVER) return null;
    const progress = await this.repo.weeklyProgress(w.seasonId, [userId]);
    return nt003Due(w.weekly, w.week, progress.get(userId) ?? []) ? at : null;
  }

  // ── NT-007 ──

  /**
   * NT-007 'One push from the …' (P1 Progression): 1–2 tiers below a spine
   * milestone (T3 / T20 / T30), no Battle Pass activity for 3 days, evening
   * local; skipped when NT-006 showed this week. Once per pass and milestone.
   */
  async milestoneInReach(): Promise<void> {
    const now = this.clock.now();
    const cfg = await this.config.get('battle_passes');
    const { active } = livePasses(cfg, now, placeholdersAllowed());
    if (!active) return;
    const pass = active.pass;
    const rows = new Map<string, PassStateRow>();
    await this.scheduler.localBuckets(
      (zone) => `nt007:${pass.id}:${localClock(now, zone).date}`,
      NOTIF_FALLBACK_TZ,
      (zone) => localInstant(localClock(now, zone).date, NT007_SLOT, zone),
      NT007_WINDOW_MS,
      async (after, limit) => {
        const page = await this.repo.passStates(pass.id, after, limit);
        for (const r of page) rows.set(r.userId, r);
        return page.map((r) => r.userId);
      },
      async (userIds) => {
        const recent = await this.sendLog.recentByUsers(userIds, now);
        const weekStart = this.clock.startOfWeek(now);
        const reqs: SendRequest[] = [];
        for (const userId of userIds) {
          const row = rows.get(userId);
          if (!row) continue;
          const tier = tierReached(row.bpxp, row.tiersBought, cfg.tier_bpxp);
          const m = nt007Milestone(tier);
          if (m === null) continue;
          const last = row.updatedAt?.getTime() ?? 0;
          if (now.getTime() - last < NT007_IDLE_MS) continue;
          if (
            (recent.get(userId) ?? []).some(
              (h) => h.nt === 'NT-006' && h.at >= weekStart,
            )
          ) {
            continue;
          }
          const reward = milestoneReward(pass, m, row.premium);
          if (!reward) continue;
          reqs.push({
            userId,
            nt: 'NT-007',
            variant: 'A',
            triggerRef: `bpm:${pass.id}:T${m}`,
            vars: {
              milestone_name: NT007_MILESTONE_NAMES[m],
              tiers_left: m - tier,
              reward_name: reward,
            },
            expiresAt: active.end.toISOString(),
          });
        }
        if (reqs.length) await this.send.sendMany(reqs);
        for (const u of userIds) rows.delete(u);
      },
    );
  }

  // ── NT-022 ──

  /**
   * NT-022 '{ee_name}: built, not bought' (P0 LiveOps): at an Earned
   * Edition row's `golive_at`, Inbox note + push to every Captain active in
   * the last 14 days; quiet hours shift it (send service), dropped after 7 d.
   */
  async earnedEditionRelease(): Promise<void> {
    const now = this.clock.now();
    const cfg = await this.config.get('earned_editions');
    for (const row of cfg.items) {
      if (!row.golive_at) continue;
      const at = new Date(row.golive_at);
      if (now < at || now.getTime() - at.getTime() > NT022_LATE_MS) continue;
      const item = storeItem(row.item);
      if (!item) continue;
      const name = item.name;
      const price = row.price_rc.toLocaleString('en-US');
      const ref = `ee:${row.item}:${at.getTime()}`;
      await this.scheduler.localBuckets(
        `nt022:${row.item}:${at.getTime()}`,
        NOTIF_FALLBACK_TZ,
        () => at,
        NT022_LATE_MS,
        (after, limit) =>
          this.repo.activeSince(
            new Date(now.getTime() - NT022_ACTIVE_MS),
            after,
            limit,
          ),
        async (userIds) => {
          for (const userId of userIds) {
            await this.trigger.writeInbox({
              userId,
              type: InboxMessageType.EARNED_EDITION,
              sourceRef: ref,
              vars: { ee_name: name, price_rc: price },
              deeplink: `sultanx://store/earned/${row.item}`,
            });
          }
          await this.send.sendMany(
            userIds.map((userId) => ({
              userId,
              nt: 'NT-022',
              variant: 'A',
              triggerRef: ref,
              vars: { ee_name: name, price_rc: price, id: row.item },
              expiresAt: new Date(
                at.getTime() + NT022_EXPIRES_MS,
              ).toISOString(),
            })),
          );
        },
      );
    }
  }

  // ── NT-028 ──

  /**
   * NT-028 'Grace week is open' (P1 Monetization): grace day 1, 12:00 local;
   * Battle Pass participants with 1 <= tier < 30. Inbox note + push,
   * expires at the grace end.
   */
  async graceOpen(): Promise<void> {
    const now = this.clock.now();
    const cfg = await this.config.get('battle_passes');
    const { grace } = livePasses(cfg, now, placeholdersAllowed());
    if (!grace) return;
    const pass = grace.pass;
    const seasons = (await this.config.get('season_calendar')).seasons;
    const seasonNo = Math.max(1, this.clock.seasonIndex(seasons, grace.start));
    const ref = `grace:${pass.id}`;
    const rows = new Map<string, PassStateRow>();
    await this.scheduler.localBuckets(
      `nt028:${pass.id}`,
      NOTIF_FALLBACK_TZ,
      (zone) => nt028Target(grace.end, zone),
      NT028_WINDOW_MS,
      async (after, limit) => {
        const page = await this.repo.passStates(pass.id, after, limit);
        for (const r of page) rows.set(r.userId, r);
        return page.map((r) => r.userId);
      },
      async (userIds) => {
        const due = userIds.filter((u) => {
          const r = rows.get(u);
          return (
            !!r &&
            nt028Eligible(tierReached(r.bpxp, r.tiersBought, cfg.tier_bpxp))
          );
        });
        for (const u of userIds) rows.delete(u);
        for (const userId of due) {
          await this.trigger.writeInbox({
            userId,
            type: InboxMessageType.BP_GRACE,
            sourceRef: ref,
            vars: { season_no: seasonNo },
          });
        }
        if (due.length === 0) return;
        await this.send.sendMany(
          due.map((userId) => ({
            userId,
            nt: 'NT-028',
            variant: 'A',
            triggerRef: ref,
            vars: { season_no: seasonNo },
            expiresAt: grace.graceEnd.toISOString(),
          })),
        );
      },
    );
  }
}

/** `{rc_total}`: the base RC of the open weekly contracts (Mission Machine R14). */
export function rcTotal(
  open: readonly WeeklyMission[],
  table: Parameters<typeof missionRc>[2],
): number {
  return open.reduce(
    (sum, m) =>
      sum +
      (missionRc(
        MissionType.WEEKLY,
        (m.difficulty as MissionDifficulty) ?? MissionDifficulty.EASY,
        table,
      ) ?? 0),
    0,
  );
}

/**
 * `{reward_name}`: the free-track item at the milestone; the Premium item
 * when the free tier is blank and Premium is owned; null = nothing for this
 * Captain there (no push).
 */
export function milestoneReward(
  pass: BattlePassDef,
  milestone: number,
  premium: boolean,
): string | null {
  const t = pass.tiers.find((x) => x.tier === milestone);
  if (!t) return null;
  const code = t.free ?? (premium ? t.premium : null);
  if (!code) return null;
  return itemView(code, pass.test_rewards, pass.placeholders[code]).name;
}
