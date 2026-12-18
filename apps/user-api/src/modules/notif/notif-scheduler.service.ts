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
import { SendLogRepository } from './repositories/send-log.repository';
import {
  CampaignRepository,
  type CampaignRow,
  SchedMarkRepository,
  TemplateRepository,
} from './repositories/notif-admin.repositories';
import { TemplateLocale } from './schemas/notif-template.schema';
import {
  NotifSourcesRepository,
  type SegmentCursor,
} from './repositories/notif-sources.repository';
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
import { findNt, ntVariant } from './notif.catalog';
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

/** BF15 · NT-004 for one Captain: the vaults with today's claim still open. */
export interface VaultReminderDue {
  userId: string;
  /** Sum of the daily RG of those vaults (Copy `{rg_daily}`). */
  rgDaily: number;
  /** "Falcon Vault", "Royal Vault" or both (Copy `{sku_name}`). */
  skuName: string;
  /**
   * BF15b · Copy B "Banked note" (Notifications Copy, GDD 2026-11-26: a
   * state rule, not an A/B test): set when the Captain has 1+ unclaimed
   * earlier days banked in the current term = the days left in that term
   * (`{bank_days}`); null → Copy A.
   */
  bankDays: number | null;
}

/**
 * BF15 · M19 subscription audiences, registered by the subscriptions service
 * (the notif module cannot import iap: iap imports notif).
 */
export interface SubscriptionAudience {
  /** NT-004: Captains with a paid, auto-renewing Falcon / Royal vault, id order. */
  vaultHolders(after: string | null, limit: number): Promise<string[]>;
  /**
   * NT-004: who gets it today. Skips Captains who claimed today, cancelled-
   * pending vaults (auto-renew off) and vaults in grace (nothing to claim
   * until the payment goes through, Subscriptions #19).
   */
  vaultReminders(userIds: string[], now: Date): Promise<VaultReminderDue[]>;
  /** NT-020: VIP members now (paid or in grace: perks stay), id order. */
  vipMembers(after: string | null, limit: number): Promise<string[]>;
}

/**
 * BF26 EX-011 · NT-010 (Maulik §89 #1): one drop night's go-live per
 * switchback country (the store's golive for that country's arm).
 */
export interface DropPushPlan {
  dropId: string;
  /** The live calendar's go-live (Captains outside the switchback countries). */
  liveAt: Date;
  /** Country (ISO alpha-2) → its store golive for this drop. */
  countries: ReadonlyMap<string, Date>;
}

/**
 * BF26 NT-010 timing, registered by the Store (no Store import here). `plan`
 * is null while no country × drop test is live.
 */
export interface DropPushTiming {
  plan(around: Date): Promise<DropPushPlan | null>;
  /**
   * BF80: the earlier-car week (Store Design #9) of the drop near `around`:
   * its kind and the car's name, else null. Optional: no Store, no such weeks.
   */
  featuredAround?(around: Date): Promise<FeaturedWeek | null>;
  /** The saved store country of each Captain that has one. */
  countriesOf(userIds: string[]): Promise<Map<string, string>>;
}

/**
 * BF80 · NT-010 in an earlier-car week (Store Design #9 / #13): variant C
 * ('{car_name} is Car of the week') in the launch month, variant D
 * ('{car_name} is back') after it. They replace variant A for everyone that
 * week and are not A/B arms, so EX-034 gives no variant that week.
 */
export interface FeaturedWeek {
  kind: 'car_of_week' | 'redrop';
  carName: string;
}

/** NT-010 copy variant of an earlier-car week. */
export const FEATURED_NT010_VARIANT: Record<FeaturedWeek['kind'], string> = {
  car_of_week: 'C',
  redrop: 'D',
};

/** NT-004: 19:00 local (Notifications Triggers), until quiet hours start (23:00). */
export const VAULT_REMINDER_SLOT = '19:00';
const VAULT_REMINDER_WINDOW = 4 * HOUR;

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
/** `pauseReason` prefix of an error-spike auto-pause (ADM-25 banner). */
export const ERROR_SPIKE_PAUSE = 'Auto-paused · error spike';

@Injectable()
export class NotifSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(NotifSchedulerService.name);
  private running = false;
  private wishlistCheck: WishlistCheck | null = null;
  private subscriptions: SubscriptionAudience | null = null;
  private dropPush: DropPushTiming | null = null;
  /** BF25: senders registered by the `notif-senders` module (run after the built-in jobs). */
  private readonly extraJobs: { name: string; run: () => Promise<void> }[] = [];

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
    @Optional() private readonly sendLog?: SendLogRepository,
    @Optional() private readonly templates?: TemplateRepository,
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
      await this.safe('NT-004', () => this.vaultReminder());
      await this.safe('NT-020', () => this.vipPlateWindow());
      for (const job of this.extraJobs) await this.safe(job.name, job.run);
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
    const plan = await this.dropPlan(c, date);
    const featured = await this.featuredWeek(c, date);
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
        plan ? { skip: new Set(plan.countries.keys()) } : undefined,
        featured,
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
    // BF26 NT-010: each switchback country at its own store golive.
    for (const [country, at] of plan?.countries ?? []) {
      if (now < at || now.getTime() - at.getTime() > LATE_MS) continue;
      const key = `camp:${String(c._id)}:${date}:cc:${country}`;
      if (!(await this.marks.claim(key, now))) continue;
      const stopped = await this.fanOut(
        c,
        date,
        null,
        NOTIF_FALLBACK_TZ,
        { only: country },
        featured,
      );
      if (stopped) {
        await this.marks.release(key);
        return;
      }
    }
    let last = c.schedule.local_time
      ? targetOf(c, date, LATEST_ZONE)
      : targetOf(c, date, SERVER_ZONE);
    for (const at of plan?.countries.values() ?? []) {
      if (at > last) last = at;
    }
    if (
      now.getTime() >=
      last.getTime() + (c.schedule.local_time ? LATE_MS : 0)
    ) {
      await this.advance(c, date, now);
    }
  }

  /**
   * BF80: the earlier-car week this NT-010 run falls in (kind + car name),
   * else null. A failed read sends the normal text rather than nothing.
   */
  private async featuredWeek(
    c: CampaignRow,
    date: string,
  ): Promise<FeaturedWeek | null> {
    if (c.nt !== 'NT-010' || !this.dropPush?.featuredAround) return null;
    try {
      return await this.dropPush.featuredAround(targetOf(c, date, SERVER_ZONE));
    } catch (e) {
      this.logger.warn(`NT-010 featured-week check failed: ${String(e)}`);
      return null;
    }
  }

  /**
   * BF80: the copy of the earlier-car week's variant (C or D): the approved
   * template when there is one, else the GDD text (Notifications › Copy).
   */
  private async featuredCopy(
    c: CampaignRow,
    week: FeaturedWeek,
  ): Promise<CampaignCopy | null> {
    const variant = FEATURED_NT010_VARIANT[week.kind];
    const [en, ar] = await Promise.all([
      this.templates?.approved(c.nt, variant, TemplateLocale.EN) ?? null,
      this.templates?.approved(c.nt, variant, TemplateLocale.AR) ?? null,
    ]);
    const item = findNt(c.nt);
    const gdd = item ? ntVariant(item, variant) : null;
    if (!en && !gdd) return null;
    return {
      variant,
      template_en: en ? String(en._id) : null,
      template_ar: ar ? String(ar._id) : null,
      title_en: en?.title ?? gdd!.title,
      body_en: en?.body ?? gdd!.body,
      cta_en: en?.cta ?? gdd!.cta,
      title_ar: ar?.title ?? null,
      body_ar: ar?.body ?? null,
      cta_ar: ar?.cta ?? null,
      image_url: en?.imageUrl ?? null,
    };
  }

  /**
   * BF26 EX-011 · NT-010 (Maulik §89 #1): while a country × drop switchback is
   * live, Captains in its countries get the drop push at their country's
   * store golive (arm B 21:00 GST, arm A 20:00 GST) instead of the campaign
   * slot; everyone else keeps the campaign's own schedule. Null for other
   * campaigns, with no live switchback, or on a read failure.
   */
  private async dropPlan(
    c: CampaignRow,
    date: string,
  ): Promise<DropPushPlan | null> {
    if (c.nt !== 'NT-010' || !this.dropPush) return null;
    try {
      const plan = await this.dropPush.plan(targetOf(c, date, SERVER_ZONE));
      return plan && plan.countries.size > 0 ? plan : null;
    } catch (e) {
      this.logger.warn(`NT-010 drop timing unavailable: ${String(e)}`);
      return null;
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

  /**
   * Sends one run to the Captains in `zones` (null = every zone); true when the
   * campaign stopped. BF26 NT-010: `country.only` keeps one store country,
   * `country.skip` leaves those countries for their own golive.
   */
  private async fanOut(
    c: CampaignRow,
    date: string,
    zones: Set<string> | null,
    fallbackTz: string,
    country?: { only?: string; skip?: ReadonlySet<string> },
    featured?: FeaturedWeek | null,
  ): Promise<boolean> {
    const id = String(c._id);
    const featuredCopy = featured ? await this.featuredCopy(c, featured) : null;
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
      if (country && this.dropPush && ids.length > 0) {
        const of = await this.dropPush.countriesOf(ids);
        ids = ids.filter((u) => {
          const cc = of.get(u);
          if (country.only) return cc === country.only;
          return !(cc && country.skip?.has(cc));
        });
      }
      if (zones && c.schedule.local_time) {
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
      if (featured && featuredCopy) {
        // BF80: C / D replace A for everyone this week: no arm, no EX-034
        // variant (the permanent holdout of the campaign still applies).
        const vars = { ...c.vars, car_name: featured.carName };
        requests = ids.map((userId) => request(userId, featuredCopy, { vars }));
      } else if (c.expId) {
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
      if (await this.errorSpike(c)) return true;
    }
  }

  /**
   * ADM-25 error spike (Ashish 2026-12-01 row 13): after each batch, a push
   * campaign whose failed sends are over the guardrail % of its sends in the
   * window (once the window holds the minimum number of sends) is paused.
   * Resume is manual (ADM-25). True when it stopped the campaign.
   */
  async errorSpike(c: CampaignRow): Promise<boolean> {
    if (!this.sendLog || c.channel !== CampaignChannel.PUSH) return false;
    const now = this.clock.now();
    const g = await this.config.get('notif_guardrails');
    const recent = await this.sendLog.countsFor({
      campaignId: c._id,
      isTest: false,
      at: { $gte: new Date(now.getTime() - g.error_spike_window_min * 60_000) },
    });
    const failed = recent.outcomes[SendOutcome.FAILED] ?? 0;
    const total = (recent.outcomes[SendOutcome.SENT] ?? 0) + failed;
    if (total < g.error_spike_min_sends) return false;
    if (failed * 100 <= g.error_spike_fail_pct * total) return false;
    const reason =
      `${ERROR_SPIKE_PAUSE}: ${failed} of ${total} sends failed in ` +
      `${g.error_spike_window_min} min (over ${g.error_spike_fail_pct}%)`;
    const paused = await this.campaigns.update(
      c._id,
      [CampaignStatus.RUNNING],
      { status: CampaignStatus.PAUSED, pauseReason: reason, updatedAt: now },
    );
    if (paused) this.logger.warn(`${c.nt} ${String(c._id)} ${reason}`);
    return true;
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

  /**
   * BF34b #5: is this Captain in the segment now? Same queries as the
   * campaign sends; a segment the game cannot resolve yet answers false.
   */
  async isInSegment(segmentId: string, userId: string): Promise<boolean> {
    const page = await this.segmentPage(segmentId, { only: userId }, 1);
    return page.length === 1;
  }

  /** Segment members in id order (Mongo-backed segments only). */
  async segmentPage(
    segmentId: string,
    after: SegmentCursor,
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

  /** BF25: a sender of the `notif-senders` module joins every tick (once per name). */
  addJob(name: string, run: () => Promise<void>): void {
    if (this.extraJobs.some((j) => j.name === name)) return;
    this.extraJobs.push({ name, run });
  }

  // ── NT-012: wishlist (Notifications: "On restock event; affordability check daily 19:30 local") ──

  /** The Store registers its check here (M22). */
  /** BF26: the Store registers the EX-011 drop timing for NT-010. */
  setDropPushTiming(timing: DropPushTiming | null): void {
    this.dropPush = timing;
  }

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

  // ── BF15 · NT-004 vault reminder / NT-020 VIP plate window (M19 audiences) ──

  /** The subscriptions service registers its audiences here (BF15). */
  setSubscriptionAudience(audience: SubscriptionAudience | null): void {
    this.subscriptions = audience;
  }

  /**
   * NT-004 "Your vault is open" (Notifications Catalog / Triggers / Copy):
   * Push, Monetization, P0, at 19:00 local to Captains whose sub_status has
   * falcon / royal and who have not claimed today; claimed and cancelled-
   * pending vaults excluded; expires at the daily reset (Asia/Riyadh). Copy
   * A; BF15b: Copy B "Banked note" instead when the Captain has 1+ unclaimed
   * earlier days banked in the current term (a state rule, not an A/B test;
   * `{bank_days}` = days left in the term). EX-033 (existence holdout) stays
   * listed only. Caps, quiet hours, the Monetization toggle and the 20 h
   * dedupe are the send service's.
   */
  async vaultReminder(): Promise<void> {
    const a = this.subscriptions;
    if (!a) return;
    const now = this.clock.now();
    const day = this.clock.dayKey(now);
    const reset = this.clock.startOfNextDay(now);
    await this.localBuckets(
      (zone) => `nt004:${localClock(now, zone).date}`,
      NOTIF_FALLBACK_TZ,
      (zone) =>
        localInstant(localClock(now, zone).date, VAULT_REMINDER_SLOT, zone),
      VAULT_REMINDER_WINDOW,
      (after, limit) => a.vaultHolders(after, limit),
      async (userIds) => {
        const due = await a.vaultReminders(userIds, this.clock.now());
        if (!due.length) return;
        await this.send.sendMany(
          due.map((d): SendRequest => {
            // BF15b: B "Banked note" when earlier days are banked, else A.
            const vars: Record<string, string | number> =
              d.bankDays !== null
                ? { rg_daily: d.rgDaily, bank_days: d.bankDays }
                : { rg_daily: d.rgDaily, sku_name: d.skuName };
            return {
              userId: d.userId,
              nt: 'NT-004',
              variant: d.bankDays !== null ? 'B' : 'A',
              triggerRef: `vault:${day}`,
              vars,
              deeplink: 'sultanx://house/vault',
              expiresAt: reset.toISOString(),
            };
          }),
        );
      },
    );
  }

  /**
   * NT-020 "Your VIP plate window is open" (Push, Monetization, P1): at the
   * start of a Crown / 2-digit auction's VIP early window (Number Plate
   * Economy #17), quiet-safe, to VIP Captains with Monetization on; skipped
   * when the Captain shows no plate interest and never bid (Triggers).
   * Auctions opening together (a batch) send one push naming the headline
   * plate; it expires at the window's end.
   */
  async vipPlateWindow(): Promise<void> {
    const a = this.subscriptions;
    if (!a) return;
    const now = this.clock.now();
    const open = await this.sources.vipWindowsOpen(now);
    const byStart = new Map<number, typeof open>();
    for (const w of open) {
      const k = w.startsAt.getTime();
      byStart.set(k, [...(byStart.get(k) ?? []), w]);
    }
    for (const [start, list] of byStart) {
      if (!(await this.marks.claim(`nt020:${start}`, now))) continue;
      const head = headlineAuction(list);
      let after: string | null = null;
      for (;;) {
        const page = await a.vipMembers(after, PAGE);
        if (page.length === 0) break;
        after = page[page.length - 1];
        const keen = await this.sources.plateInterest(page);
        const ids = page.filter((u) => keen.has(u));
        if (ids.length) {
          await this.send.sendMany(
            ids.map((userId) => ({
              userId,
              nt: 'NT-020',
              variant: 'A',
              triggerRef: `vipwin:${start}`,
              vars: { plate_number: head.plate },
              expiresAt: head.vipUntil.toISOString(),
            })),
          );
        }
        if (page.length < PAGE) break;
      }
    }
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
      // NEW-1: the index always applies to all five sources.
      const appliesTo = PROSPERITY_SOURCES.join(',');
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
   * `pageOf`) to `run`. `key` may depend on the zone (a per-local-date key);
   * so may `window` (BF25 NT-003: until 21:00 local). Public for the BF25
   * senders.
   */
  async localBuckets(
    key: string | ((zone: string) => string),
    fallback: string,
    targetOf: (zone: string) => Date,
    window: number | ((zone: string) => number),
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
      const w = typeof window === 'function' ? window(zone) : window;
      if (now < t || now.getTime() - t.getTime() > w) continue;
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

/**
 * BF15 · NT-020: the plate a batch's push names: a Crown auction before a
 * 2-digit one, then the fewest digits (A 7 before A 77), then display order.
 */
export function headlineAuction<
  T extends { plate: string; kind: string; number: string },
>(list: readonly T[]): T {
  return [...list].sort(
    (x, y) =>
      Number(x.kind !== 'crown') - Number(y.kind !== 'crown') ||
      x.number.length - y.number.length ||
      x.plate.localeCompare(y.plate),
  )[0];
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
