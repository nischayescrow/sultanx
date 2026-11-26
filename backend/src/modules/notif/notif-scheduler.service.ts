import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { AnalyticsExposureService } from '@/modules/analytics/analytics-exposure.service';
import { ClockService } from '@/modules/clock/clock.service';
import { AbService } from '@/modules/config/ab.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { InboxService } from '@/modules/inbox/inbox.service';
import { InboxMessageType } from '@/modules/inbox/types/inbox.types';
import { indexAt } from '@/modules/config/prosperity.service';
import { PROSPERITY_SOURCES } from '@/modules/config/keys/prosperity.schema';
import { regularAt } from '@/modules/wallet/regular-captain';
import {
  NOTIF_FALLBACK_TZ,
  addDays,
  localClock,
  localInstant,
  zoneOf,
} from './notif-policy';
import { NotifQueueService } from './notif-queue.service';
import {
  NotifSendService,
  type SendRequest,
  type SendResult,
} from './notif-send.service';
import { NotifService } from './notif.service';
import { DeviceTokenRepository } from './repositories/device-token.repository';
import { NotifProfileRepository } from './repositories/notif-profile.repository';
import {
  CampaignRepository,
  type CampaignRow,
  SchedMarkRepository,
} from './repositories/notif-admin.repositories';
import { NotifSourcesRepository } from './repositories/notif-sources.repository';
import {
  type CampaignCopy,
  CampaignChannel,
  CampaignRepeat,
  CampaignStatus,
} from './schemas/notif-campaign.schema';
import { abArm } from './notif-policy';
import {
  type CampaignArm,
  campaignArmOf,
  controlVariantOf,
} from './notif-experiments';
import { findNt } from './notif.catalog';
import { findSegment } from './notif-segments';
import { SendOutcome, SuppressReason } from './types/notif.types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const PAGE = 500;
/** A bucket that matured more than this long ago is skipped (server was down). */
const LATE_MS = 6 * HOUR;
/** Zones that bound one local date (UTC+14 … UTC−12). */
const EARLIEST_ZONE = 'Etc/GMT-14';
const LATEST_ZONE = 'Etc/GMT+12';
const SERVER_ZONE = 'Asia/Riyadh';

/**
 * M22 NT-012 wishlist check, registered by the Store (no Store import here).
 * `page` lists Captains with a wishlist in id order; `check` runs the
 * check for them ('daily' = every trigger, 'restock' = back in stock only);
 * `restockId` is the live Re-Drop id, if any.
 */
export interface WishlistCheck {
  page(after: string | null, limit: number): Promise<string[]>;
  check(userIds: string[], mode: 'daily' | 'restock'): Promise<number>;
  restockId(): Promise<string | null>;
}

/** NT-012 affordability check: 19:30 local, until quiet hours start (23:00). */
export const WISH_CHECK_SLOT = '19:30';
const WISH_CHECK_WINDOW = 3.5 * HOUR;

/**
 * The 15-minute scheduler (Architecture "Scheduler"): local-time buckets by
 * device zone, idempotent per date key (run markers + the send_log claim
 * key), so a missed tick is picked up by the next one. Runs:
 * admin campaigns; NT-008 season ending (T-7d / T-24h, 12:00 local);
 * NT-018 auction closes in 1 hour; NT-031 Treasury Statement; NT-033 Monday
 * payday (first 10:00–21:00 window after the Riyadh reset); NT-034 season
 * results (Inbox, season day 1); NT-012 wishlist (19:30 local, restock at
 * once); the daily stale-token sweep.
 * `NOTIF_SCHEDULER=off` disables the tick (tests drive `tick()` directly).
 */
@Injectable()
export class NotifSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(NotifSchedulerService.name);
  private running = false;
  private wishlistCheck: WishlistCheck | null = null;

  constructor(
    private readonly queue: NotifQueueService,
    private readonly send: NotifSendService,
    private readonly notif: NotifService,
    private readonly campaigns: CampaignRepository,
    private readonly marks: SchedMarkRepository,
    private readonly sources: NotifSourcesRepository,
    private readonly profiles: NotifProfileRepository,
    private readonly tokens: DeviceTokenRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => InboxService))
    private readonly inbox: InboxService,
    @Optional() private readonly ab?: AbService,
    @Optional() private readonly exposures?: AnalyticsExposureService,
  ) {}

  onModuleInit(): void {
    if (process.env.NOTIF_SCHEDULER === 'off') return;
    this.queue.setTickHandler(() => this.tick());
    // An emergency Prosperity hotfix is live at activation (B7).
    this.config.onChange((msg) => {
      if (msg.key === 'prosperity')
        void this.safe('NT-031', () => this.treasury());
    });
  }

  /** One scheduler pass; overlapping passes in this process are skipped. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.safe('campaigns', () => this.runCampaigns());
      await this.safe('NT-018', () => this.auctionEnding());
      await this.safe('NT-008', () => this.seasonEnding());
      await this.safe('NT-031', () => this.treasury());
      await this.safe('NT-033', () => this.payday());
      await this.safe('NT-034', () => this.seasonResults());
      await this.safe('NT-012', () => this.wishlist());
      await this.safe('tokens', () => this.tokenSweep());
    } finally {
      this.running = false;
    }
  }

  // ── Campaigns ──

  async runCampaigns(): Promise<void> {
    const now = this.clock.now();
    for (const c of await this.campaigns.due(now)) {
      await this.runCampaign(c, now);
    }
  }

  private async runCampaign(c: CampaignRow, now: Date): Promise<void> {
    const date = runDate(c);
    if (!date) return;
    let row: CampaignRow | null = c;
    if (c.status === CampaignStatus.SCHEDULED) {
      row = await this.campaigns.update(c._id, [CampaignStatus.SCHEDULED], {
        status: CampaignStatus.RUNNING,
        updatedAt: now,
      });
      if (!row) return;
    }
    const zones = await this.candidateZones(c, NOTIF_FALLBACK_TZ);
    const due: string[] = [];
    for (const zone of zones) {
      const target = targetOf(c, date, zone);
      if (now < target || now.getTime() - target.getTime() > LATE_MS) continue;
      if (
        await this.marks.claim(`camp:${String(c._id)}:${date}:${zone}`, now)
      ) {
        due.push(zone);
      }
    }
    if (due.length) {
      const stopped = await this.fanOut(
        c,
        date,
        new Set(due),
        NOTIF_FALLBACK_TZ,
      );
      if (stopped) {
        // Paused or cancelled mid-run: the zones are redone on resume; the
        // claim key keeps every Captain at one push.
        for (const zone of due) {
          await this.marks.release(`camp:${String(c._id)}:${date}:${zone}`);
        }
        return;
      }
    }
    const last = c.schedule.local_time
      ? targetOf(c, date, LATEST_ZONE)
      : targetOf(c, date, SERVER_ZONE);
    if (
      now.getTime() >=
      last.getTime() + (c.schedule.local_time ? LATE_MS : 0)
    ) {
      await this.advance(c, date, now);
    }
  }

  /** Next run date, or COMPLETED. */
  private async advance(c: CampaignRow, date: string, now: Date) {
    const next =
      c.schedule.mode === 'recurring' ? nextDate(c, addDays(date, 1)) : null;
    await this.campaigns.update(
      c._id,
      [CampaignStatus.RUNNING, CampaignStatus.SCHEDULED],
      next
        ? {
            status: CampaignStatus.SCHEDULED,
            nextRunAt: firstTarget(c, next),
            updatedAt: now,
          }
        : { status: CampaignStatus.COMPLETED, nextRunAt: null, updatedAt: now },
    );
  }

  /** Sends one run to the Captains in `zones`; true when the campaign stopped. */
  private async fanOut(
    c: CampaignRow,
    date: string,
    zones: Set<string>,
    fallbackTz: string,
  ): Promise<boolean> {
    const id = String(c._id);
    let after: string | null = null;
    for (;;) {
      const page = await this.segmentPage(c.segmentId, after, PAGE);
      if (page.length === 0) return false;
      after = page[page.length - 1];

      const fresh = await this.campaigns.findById(id);
      if (!fresh || fresh.status !== CampaignStatus.RUNNING) return true;

      let ids = page;
      if (c.channel === CampaignChannel.PUSH) {
        const withTokens = new Set(
          (await this.tokens.findByUsers(page)).map((t) => String(t.userId)),
        );
        ids = page.filter((u) => withTokens.has(u));
      }
      if (c.schedule.local_time) {
        const profiles = new Map(
          (await this.profiles.findByUsers(ids)).map((p) => [
            String(p.userId),
            p,
          ]),
        );
        ids = ids.filter((u) =>
          zones.has(zoneOf(profiles.get(u) ?? null, fallbackTz)),
        );
      }
      if (ids.length === 0) continue;

      const ref = `camp:${id}:${date}`;
      if (c.channel === CampaignChannel.INBOX) {
        let written = 0;
        for (const userId of ids) {
          const res = await this.inbox.write({
            userId,
            type: InboxMessageType.ADMIN_NOTICE,
            sourceRef: ref,
            text: c.notice ?? { en: '', ar: null },
          });
          if (res.created) written += 1;
        }
        await this.campaigns.incCounters(c._id, {
          inbox: written,
          targeted: ids.length,
        });
        continue;
      }

      const request = (
        userId: string,
        copy: CampaignCopy,
        over: Partial<SendRequest> = {},
      ): SendRequest => ({
        userId,
        nt: c.nt,
        variant: copy.variant,
        vars: c.vars,
        triggerRef: ref,
        copy: {
          en: { title: copy.title_en, body: copy.body_en, cta: copy.cta_en },
          ar:
            copy.title_ar && copy.body_ar
              ? { title: copy.title_ar, body: copy.body_ar, cta: copy.cta_ar }
              : null,
          imageUrl: copy.image_url,
        },
        deeplink: c.deeplink,
        campaignId: id,
        templateId: copy.template_en,
        holdoutPercent: c.holdoutPercent,
        allowDefer: false,
        ...over,
      });

      let requests: SendRequest[];
      let arms: Map<string, CampaignArm> | null = null;
      if (c.expId) {
        // BF14: the LY-05 assignment picks the arm (sticky), not split_percent.
        arms = await this.experimentArms(c.expId, c.copies, ids);
        requests = ids.map((userId) => {
          const arm = arms!.get(userId)!;
          if (arm.kind === 'holdout') {
            // Nothing sent (AB #19): the send path logs it as a holdout
            // suppression with variant `holdout` (100 = always held out).
            return request(userId, c.copies[0], {
              variant: arm.variant,
              holdoutPercent: 100,
            });
          }
          return request(userId, copyOf(c.copies, arm.variant));
        });
      } else {
        requests = ids.map((userId) => {
          const arm = c.splitPercent ? abArm(userId, id, c.splitPercent) : 'A';
          const copy = arm === 'B' && c.copies[1] ? c.copies[1] : c.copies[0];
          return request(userId, copy);
        });
      }
      const results = await this.send.sendMany(requests);
      if (c.expId && arms) {
        await this.exposeCampaignTest(c.expId, c, arms, results);
      }
      const inc: Record<string, number> = { targeted: ids.length };
      for (const r of results) {
        const key =
          r.outcome === SendOutcome.SUPPRESSED
            ? `suppressed_${r.reason}`
            : r.outcome;
        inc[key] = (inc[key] ?? 0) + 1;
      }
      await this.campaigns.incCounters(c._id, inc);
    }
  }

  /**
   * BF14: each Captain's place in an `exp_id` campaign, from Kanak's A/B
   * service (LY-05 `hash(user_id + "ly05_" + exp_id)`; GH checked first).
   * No A/B service or an unreadable registry → the control copy, no exposure.
   */
  private async experimentArms(
    expId: string,
    copies: CampaignCopy[],
    ids: string[],
  ): Promise<Map<string, CampaignArm>> {
    let control = copies[0]?.variant ?? 'A';
    try {
      const ab = await this.config.get('ab');
      control =
        controlVariantOf(ab.experiments.find((e) => e.exp_id === expId)) ??
        control;
    } catch {
      // registry unreadable: control copy (experimentFor is null too)
    }
    const arms = new Map<string, CampaignArm>();
    await Promise.all(
      ids.map(async (userId) => {
        const assignment =
          (await this.ab?.experimentFor(userId, expId)) ?? null;
        const holdout =
          !assignment && ((await this.ab?.holdoutFor(userId, expId)) ?? false);
        arms.set(userId, campaignArmOf(assignment, holdout, control));
      }),
    );
    return arms;
  }

  /**
   * BF14 exposure points (AB #19): EX-034 / EX-035 = the Captain's first
   * NT-010 / NT-023 send in the test campaign → EV-039 with the arm. A
   * holdout Captain is exposed at the same point with nothing sent, unless
   * the kill switch stopped the run or they opted out of the category (an
   * arm Captain who opted out gets no send, so no exposure either). Kanak's
   * exposure service keeps it to once per Captain per experiment.
   */
  private async exposeCampaignTest(
    expId: string,
    c: CampaignRow,
    arms: Map<string, CampaignArm>,
    results: SendResult[],
  ): Promise<void> {
    if (!this.exposures) return;
    const category = findNt(c.nt)?.category ?? null;
    const held = results.filter(
      (r) =>
        r.outcome === SendOutcome.SUPPRESSED &&
        r.reason === SuppressReason.HOLDOUT &&
        arms.get(r.userId)?.kind === 'holdout',
    );
    const profiles = new Map(
      held.length
        ? (await this.profiles.findByUsers(held.map((r) => r.userId))).map(
            (p) => [String(p.userId), p],
          )
        : [],
    );
    const exposures: Promise<boolean>[] = [];
    for (const r of results) {
      const arm = arms.get(r.userId);
      if (!arm || arm.kind === 'control') continue;
      if (arm.kind === 'arm') {
        // Sent with this arm's own copy (a registry edit can leave an arm
        // without a copy: it got the control copy and is not exposed).
        if (
          r.outcome === SendOutcome.SENT &&
          c.copies.some((x) => x.variant === arm.variant)
        ) {
          exposures.push(
            this.exposures.exposeOnce(r.userId, expId, arm.variant),
          );
        }
        continue;
      }
      if (
        r.outcome !== SendOutcome.SUPPRESSED ||
        r.reason !== SuppressReason.HOLDOUT
      ) {
        continue;
      }
      const p = profiles.get(r.userId);
      const optedOut =
        !!p && (!p.pushEnabled || (category && !p.categories?.[category]));
      if (!optedOut) {
        exposures.push(this.exposures.exposeOnce(r.userId, expId, arm.variant));
      }
    }
    await Promise.all(exposures);
  }

  /** Segment members in id order (Mongo-backed segments only). */
  async segmentPage(
    segmentId: string,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const now = this.clock.now();
    switch (findSegment(segmentId)?.available ? segmentId : null) {
      case 'SG-01':
        return this.sources.newPlayers(now, after, limit);
      case 'SG-03':
        return this.sources.weeklyRankedDrifters(
          this.clock.startOfWeek(now),
          after,
          limit,
        );
      case 'SG-05':
        return this.sources.lapsed(now, after, limit);
      case 'SG-06':
        return this.sources.subStatusSegment('SG-06', now, after, limit);
      case 'SG-07':
        return this.sources.subStatusSegment('SG-07', now, after, limit);
      default:
        return [];
    }
  }

  private async candidateZones(
    c: CampaignRow,
    fallback: string,
  ): Promise<string[]> {
    if (!c.schedule.local_time) return [SERVER_ZONE];
    const names = await this.profiles.zonesOf();
    const zones = new Set<string>([zoneOf(null, fallback)]);
    for (const n of names) zones.add(zoneOf({ tzName: n }, fallback));
    return [...zones];
  }

  // ── NT-018: closes in 1 hour (quiet hours not exempt: skip, never shift) ──

  async auctionEnding(): Promise<void> {
    const now = this.clock.now();
    const auctions = await this.sources.auctionsEndingBetween(
      new Date(now.getTime() + 45 * MIN),
      new Date(now.getTime() + 60 * MIN),
    );
    for (const a of auctions) {
      const bidders = await this.sources.openBidders(a.id);
      await this.send.sendMany(
        bidders.map((b) => ({
          userId: b.userId,
          nt: 'NT-018',
          variant: 'A',
          triggerRef: `ending:${a.id}`,
          vars: {
            plate_number: a.plate,
            your_bid: b.amount,
            top_bid: a.topBid,
            id: a.id,
          },
          allowDefer: false,
          expiresAt: a.endsAt.toISOString(),
        })),
      );
    }
  }

  // ── NT-008: season ends in 7 days / 24 hours, 12:00 local ──

  async seasonEnding(): Promise<void> {
    const now = this.clock.now();
    const season = await this.sources.currentSeason(now);
    if (!season || season.endDate <= now) return;
    const fallback = NOTIF_FALLBACK_TZ;
    for (const [label, days] of [
      ['T7', 7],
      ['T1', 1],
    ] as const) {
      const at = new Date(season.endDate.getTime() - days * DAY);
      // The local date of `at`, 12:00, per Captain zone.
      await this.localBuckets(
        `nt008:${season.seasonId}:${label}`,
        fallback,
        (zone) => localInstant(localClock(at, zone).date, '12:00', zone),
        11 * HOUR,
        (after, limit) =>
          this.sources
            .rankedPlayers(season.seasonId, after, limit)
            .then((rows) => rows.map((r) => r.userId)),
        async (userIds) => {
          const daysLeft = Math.max(
            1,
            Math.round((season.endDate.getTime() - now.getTime()) / DAY),
          );
          for (const userId of userIds) {
            await this.inbox.write({
              userId,
              type: InboxMessageType.SEASON_ENDING,
              sourceRef: `season:${season.seasonId}:${label}`,
              vars: { days_left: daysLeft },
            });
          }
          await this.send.sendMany(
            userIds.map((userId) => ({
              userId,
              nt: 'NT-008',
              variant: 'A',
              triggerRef: `season:${season.seasonId}:${label}`,
              vars: { days_left: daysLeft },
              expiresAt: season.endDate.toISOString(),
            })),
          );
        },
      );
    }
  }

  // ── NT-033: Monday payday ──

  async payday(): Promise<void> {
    const now = this.clock.now();
    const reset = this.clock.startOfWeek(now);
    if (now.getTime() - reset.getTime() > 2 * DAY) return; // 48 h expiry
    const lastWeekStart = new Date(reset.getTime() - 7 * DAY);
    const dayKeys = Array.from({ length: 7 }, (_, i) =>
      this.clock.dayKey(new Date(lastWeekStart.getTime() + i * DAY + HOUR)),
    );
    const weekKey = this.clock.weekKey(lastWeekStart);
    const fallback = NOTIF_FALLBACK_TZ;
    const earned = new Map<string, number>();
    await this.localBuckets(
      `nt033:${weekKey}`,
      fallback,
      (zone) => {
        const local = localClock(reset, zone);
        let t = localInstant(local.date, '10:00', zone);
        if (t < reset) t = localInstant(addDays(local.date, 1), '10:00', zone);
        return t;
      },
      11 * HOUR,
      async (after, limit) => {
        const rows = await this.sources.rcEarned(dayKeys, after, limit);
        for (const r of rows) earned.set(r.userId, r.rc);
        return rows.map((r) => r.userId);
      },
      async (userIds) => {
        // Lapsed >7 d belong to NT-023.
        const opened = await this.sources.lastOpened(userIds);
        const active = userIds.filter(
          (u) => (opened.get(u)?.getTime() ?? 0) >= now.getTime() - 7 * DAY,
        );
        await this.send.sendMany(
          active.map((userId) => ({
            userId,
            nt: 'NT-033',
            variant: 'A',
            triggerRef: `payday:${weekKey}`,
            vars: { rc_week: earned.get(userId) ?? 0 },
            allowDefer: false,
          })),
        );
      },
    );
  }

  // ── NT-012: wishlist (Notifications: "On restock event; affordability check daily 19:30 local") ──

  /** The Store registers its check here (M22). */
  setWishlistCheck(check: WishlistCheck | null): void {
    this.wishlistCheck = check;
  }

  async wishlist(): Promise<void> {
    const w = this.wishlistCheck;
    if (!w) return;
    const now = this.clock.now();
    // Restock: at once, once per Re-Drop; quiet hours / Ramadan defer it in
    // the send policy like every other push.
    const redrop = await w.restockId();
    if (redrop && (await this.marks.claim(`nt012:restock:${redrop}`, now))) {
      let after: string | null = null;
      for (;;) {
        const page = await w.page(after, PAGE);
        if (page.length === 0) break;
        after = page[page.length - 1];
        await w.check(page, 'restock');
        if (page.length < PAGE) break;
      }
    }
    // Affordability (and the sale / restock catch-up): each zone's own 19:30.
    await this.localBuckets(
      (zone) => `nt012:${localClock(now, zone).date}`,
      NOTIF_FALLBACK_TZ,
      (zone) => localInstant(localClock(now, zone).date, WISH_CHECK_SLOT, zone),
      WISH_CHECK_WINDOW,
      (after, limit) => w.page(after, limit),
      async (userIds) => {
        await w.check(userIds, 'daily');
      },
    );
  }

  // ── NT-034: season results (Inbox only, season day 1) ──

  async seasonResults(): Promise<void> {
    const now = this.clock.now();
    const season = await this.sources.lastEndedSeason(now);
    if (!season || now.getTime() - season.endDate.getTime() > 7 * DAY) return;
    const key = `nt034:${season.seasonId}`;
    if (await this.marks.has(key)) return;
    const names = await this.sources.rankNames();
    let after: string | null = null;
    for (;;) {
      const rows = await this.sources.rankedPlayers(
        season.seasonId,
        after,
        PAGE,
      );
      if (rows.length === 0) break;
      after = rows[rows.length - 1].userId;
      const wins = await this.sources.winsBetween(
        rows.map((r) => r.userId),
        season.startDate,
        season.endDate,
      );
      for (const r of rows) {
        await this.inbox.write({
          userId: r.userId,
          type: InboxMessageType.SEASON_RESULTS,
          sourceRef: `season:${season.seasonId}`,
          vars: {
            season_no: season.seasonId,
            rank_name: names.get(r.rank) ?? String(r.rank),
            wins: wins.get(r.userId) ?? 0,
          },
        });
      }
    }
    await this.marks.claim(key, now);
  }

  // ── NT-031: Treasury Statement (season boundary or emergency hotfix) ──

  async treasury(): Promise<void> {
    const now = this.clock.now();
    const [prosperity, calendar, economy] = await Promise.all([
      this.config.get('prosperity'),
      this.config.get('season_calendar'),
      this.config.get('economy'),
    ]);
    const perDay = economy?.regular_rc_per_day;
    const changes = prosperity.changes;
    for (let i = 0; i < changes.length; i++) {
      const change = changes[i];
      const from = Date.parse(change.effective_from);
      // Live, and not older than a week (no back-issuing old history).
      if (from > now.getTime() || now.getTime() - from > 7 * DAY) continue;
      const before = indexAt(changes.slice(0, i), new Date(from));
      if (before === change.index) continue; // No change → no statement.
      const key = `nt031:${change.effective_from}`;
      if (await this.marks.has(key)) continue;
      const seasonNo = this.clock.seasonIndex(calendar.seasons, new Date(from));
      const appliesTo = (prosperity.applies_to ?? PROSPERITY_SOURCES).join(',');
      const regBefore = regularAt(before, perDay);
      const regAfter = regularAt(change.index, perDay);
      let after: string | null = null;
      for (;;) {
        const ids = await this.sources.activeSince(
          new Date(now.getTime() - 30 * DAY),
          after,
          PAGE,
        );
        if (ids.length === 0) break;
        after = ids[ids.length - 1];
        for (const userId of ids) {
          await this.inbox.write({
            userId,
            type: InboxMessageType.TREASURY_STATEMENT,
            sourceRef: `prosperity:${change.effective_from}`,
            vars: {
              season_no: seasonNo,
              from: before,
              to: change.index,
              emergency: change.emergency,
              // M22 ECO-06 read fields: the reason disclosed with a hotfix,
              // the sources the Index applies to, the Regular Captain example.
              disclosure: change.disclosure ?? null,
              applies_to: appliesTo,
              reg_day_from: regBefore.day,
              reg_day_to: regAfter.day,
              reg_week_from: regBefore.week,
              reg_week_to: regAfter.week,
            },
            text: { en: change.statement.en, ar: change.statement.ar },
          });
        }
      }
      await this.marks.claim(key, now);
    }
  }

  async tokenSweep(): Promise<void> {
    const now = this.clock.now();
    if (await this.marks.claim(`tokens:${this.clock.dayKey(now)}`, now)) {
      const n = await this.notif.sweepStaleTokens();
      if (n) this.logger.log(`swept ${n} stale FCM token(s)`);
    }
  }

  /**
   * Local-time buckets: for each zone whose target matured within `window`,
   * claims `${key}:${zone}` once and hands the zone's Captains (paged from
   * `pageOf`) to `run`. `key` may depend on the zone (a per-local-date key).
   */
  private async localBuckets(
    key: string | ((zone: string) => string),
    fallback: string,
    targetOf: (zone: string) => Date,
    window: number,
    pageOf: (after: string | null, limit: number) => Promise<string[]>,
    run: (userIds: string[]) => Promise<void>,
  ): Promise<void> {
    const now = this.clock.now();
    const names = await this.profiles.zonesOf();
    const zones = new Set<string>([zoneOf(null, fallback)]);
    for (const n of names) zones.add(zoneOf({ tzName: n }, fallback));
    const due = new Set<string>();
    for (const zone of zones) {
      const t = targetOf(zone);
      if (now < t || now.getTime() - t.getTime() > window) continue;
      const k = typeof key === 'function' ? key(zone) : key;
      if (await this.marks.claim(`${k}:${zone}`, now)) due.add(zone);
    }
    if (due.size === 0) return;
    let after: string | null = null;
    for (;;) {
      const page = await pageOf(after, PAGE);
      if (page.length === 0) return;
      after = page[page.length - 1];
      const profiles = new Map(
        (await this.profiles.findByUsers(page)).map((p) => [
          String(p.userId),
          p,
        ]),
      );
      const ids = page.filter((u) =>
        due.has(zoneOf(profiles.get(u) ?? null, fallback)),
      );
      if (ids.length) await run(ids);
    }
  }

  private async safe(job: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      this.logger.error(`notif scheduler ${job}: ${String(err)}`);
    }
  }
}

/** BF14: the campaign copy of an arm; the first copy when the arm has none. */
export function copyOf(copies: CampaignCopy[], variant: string): CampaignCopy {
  return copies.find((c) => c.variant === variant) ?? copies[0];
}

/** The local date (`YYYY-MM-DD`) the campaign owes a run for, from `nextRunAt`. */
function runDate(c: CampaignRow): string | null {
  if (!c.nextRunAt) return null;
  if (c.schedule.mode === 'once' && !c.schedule.local_time) return 'once';
  // nextRunAt = the slot in the earliest zone; that zone's date is the run date.
  const zone = c.schedule.local_time ? EARLIEST_ZONE : SERVER_ZONE;
  return localClock(c.nextRunAt, zone).date;
}

export function targetOf(c: CampaignRow, date: string, zone: string): Date {
  if (c.schedule.mode === 'once' && !c.schedule.local_time) {
    return new Date(c.schedule.at!);
  }
  return localInstant(date, c.schedule.slot ?? '12:00', zone);
}

/** First instant any Captain can receive the run of `date`. */
export function firstTarget(
  c: CampaignRow | { schedule: CampaignRow['schedule'] },
  date: string,
): Date {
  if (c.schedule.mode === 'once' && !c.schedule.local_time) {
    return new Date(c.schedule.at!);
  }
  const zone = c.schedule.local_time ? EARLIEST_ZONE : SERVER_ZONE;
  return localInstant(date, c.schedule.slot ?? '12:00', zone);
}

/** The first run date on or after `from` (weekly: on the weekday); null past `until`. */
export function nextDate(
  c: CampaignRow | { schedule: CampaignRow['schedule'] },
  from: string,
): string | null {
  const s = c.schedule;
  let date = from;
  if (s.repeat === CampaignRepeat.WEEKLY && s.weekday) {
    for (let i = 0; i < 7; i++) {
      const wd = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
      if (wd === s.weekday) break;
      date = addDays(date, 1);
    }
  }
  if (s.until && date > s.until) return null;
  return date;
}
