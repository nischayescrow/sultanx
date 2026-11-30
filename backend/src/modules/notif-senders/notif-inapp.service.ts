import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  livePasses,
  placeholdersAllowed,
  tierReached,
} from '@/modules/battle-pass/battle-pass.rules';
import {
  fillVars,
  findNt,
  ntVariant,
  priorityBand,
} from '@/modules/notif/notif.catalog';
import { deeplinkOf } from '@/modules/notif/notif-send.service';
import { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import { SendOutcome } from '@/modules/notif/types/notif.types';
import {
  REASK_MOMENTS,
  type ReaskMoment,
  nt006Pace,
  reaskBlock,
} from './notif-senders.rules';
import { NotifSendersRepository } from './notif-senders.repository';

export const NT_PACE = 'NT-006';
/** FTU-06 first ask (Notifications › Permission "Moment to Ask"). */
export const FIRST_ASK_MOMENT = 'first_daily_claim';

/** LOB-07a card (Lobby-Master card-pace): the in-app card fields. */
export interface PaceCardView {
  nt: string;
  variant: string;
  category: string;
  title: string;
  body: string;
  cta: string;
  deeplink: string;
  tier_now: number;
  tier_target: number;
  tiers_per_week: number;
  /** Pace bar fill, 0..1 (Tier now / target). */
  fill: number;
}

/**
 * BF25: NT-006 'Pass pace' (client in-app, LOB-07a) and the push permission
 * re-ask (Android). The server decides; the client shows.
 */
@Injectable()
export class NotifInappService {
  constructor(
    private readonly repo: NotifSendersRepository,
    private readonly sendLog: SendLogRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
  ) {}

  private weekRef(now: Date): string {
    return this.clock.weekKey(now);
  }

  /**
   * `GET /v1/notif/inapp/pace`: the NT-006 card for this session start, or
   * null. Shown when the live pass is past its first week, the Captain holds
   * Premium (TODO(BF25 Q-Ashish-4): "premium holders primarily"), is under
   * T30 and more than 5 tiers behind the T30 path, and has not seen it this
   * week (in-session once / week max).
   */
  async pace(userId: string): Promise<PaceCardView | null> {
    const now = this.clock.now();
    const cfg = await this.config.get('battle_passes');
    const { active } = livePasses(cfg, now, placeholdersAllowed());
    if (!active) return null;
    const state = await this.repo.passState(userId, active.pass.id);
    if (!state?.premium) return null;
    const tier = tierReached(state.bpxp, state.tiersBought, cfg.tier_bpxp);
    const pace = nt006Pace(tier, active.start, active.end, now);
    if (!pace) return null;
    if (await this.shownThisWeek(userId, now)) return null;
    const item = findNt(NT_PACE)!;
    const copy = ntVariant(item, 'A')!;
    const vars = {
      tier_now: pace.tierNow,
      tiers_per_week: pace.tiersPerWeek,
      target_tier: pace.tierTarget,
    };
    return {
      nt: NT_PACE,
      variant: copy.variant,
      category: item.category,
      title: fillVars(copy.title, vars),
      body: fillVars(copy.body, vars),
      cta: copy.cta ?? '',
      deeplink: deeplinkOf(item.deeplink ?? 'battle_pass'),
      tier_now: pace.tierNow,
      tier_target: pace.tierTarget,
      tiers_per_week: pace.tiersPerWeek,
      fill: Math.min(1, pace.tierNow / pace.tierTarget),
    };
  }

  private async shownThisWeek(userId: string, now: Date): Promise<boolean> {
    const recent = await this.sendLog.recentByUsers([userId], now);
    const weekStart = this.clock.startOfWeek(now);
    return (recent.get(userId) ?? []).some(
      (h) => h.nt === NT_PACE && h.at >= weekStart,
    );
  }

  /**
   * `POST /v1/notif/inapp/shown`: the card was shown. One send_log row per
   * Captain and week (claim key), outside the push caps (an in-app card is
   * not a push). False when already logged this week.
   */
  async shown(userId: string, nt: string): Promise<boolean> {
    if (nt !== NT_PACE) return false;
    const now = this.clock.now();
    const item = findNt(nt)!;
    const ref = this.weekRef(now);
    const key = `${userId}:${nt}:${ref}`;
    const id = await this.sendLog.claim({
      userId: new Types.ObjectId(userId),
      nt,
      variant: 'A',
      category: item.category,
      campaignId: null,
      templateId: null,
      triggerRef: ref,
      sendKey: key,
      claimKey: key,
      outcome: SendOutcome.SENT,
      suppressReason: null,
      capExempt: true,
      priorityBand: priorityBand(nt),
      isTest: false,
      title: null,
      body: null,
      tokens: 0,
      delivered: 1,
      errorCodes: [],
      attempts: 1,
      localMinute: null,
      deferredUntil: null,
      at: now,
    });
    return id !== null;
  }

  // ── Permission re-ask (Notifications › Permission, Android 13+) ──

  /** `POST /v1/notif/permission/asked`: FTU-06 asked (the 30 d clock starts). */
  async firstAsked(userId: string): Promise<boolean> {
    return this.repo.recordAsk(userId, {
      at: this.clock.now(),
      moment: FIRST_ASK_MOMENT,
    });
  }

  /**
   * `POST /v1/notif/permission/reask`: at a value moment (the Captain's
   * first auction bid / first subscription), whether to show the FTU-06
   * pre-prompt again: permission denied, 30 d since the last ask (else since
   * the account was made), the moment really is the first and unused, fewer
   * than 2 re-asks. A yes is recorded at once (one per moment).
   */
  async reask(
    userId: string,
    moment: string,
    permission: string,
  ): Promise<{ ask: boolean; reason: string | null }> {
    if (!(REASK_MOMENTS as readonly string[]).includes(moment)) {
      return { ask: false, reason: 'unknown_moment' };
    }
    const m = moment as ReaskMoment;
    const now = this.clock.now();
    const [asks, firstAt, createdAt] = await Promise.all([
      this.repo.asks(userId),
      this.repo.firstOf(m === 'first_auction_bid' ? 'bid' : 'sub', userId),
      this.repo.accountCreatedAt(userId),
    ]);
    const reasks = asks.filter((a) => a.moment !== FIRST_ASK_MOMENT);
    const lastAskAt = asks.reduce<Date | null>(
      (max, a) => (!max || a.at > max ? a.at : max),
      null,
    );
    const reason = reaskBlock({
      now,
      moment: m,
      permission,
      firstAt,
      lastAskAt,
      accountCreatedAt: createdAt,
      reasks: reasks.length,
      momentsUsed: reasks.map((a) => a.moment),
    });
    if (reason) return { ask: false, reason };
    const recorded = await this.repo.recordAsk(userId, { at: now, moment: m });
    return recorded
      ? { ask: true, reason: null }
      : { ask: false, reason: 'moment_used' };
  }
}
