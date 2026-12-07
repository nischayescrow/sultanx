import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AbService } from '../config/ab.service';
import {
  AB_DAILY_SHAPE_EXP,
  AB_FALCON_PRICE_EXP,
  AB_HOOK_PARAMS,
  AB_MISSION_RC_EXP,
} from '../config/keys/ab.schema';
import {
  EX013_COUNTRY_MISMATCH,
  ex013MismatchAlert,
} from '../analytics/ab-exposure-report';
import {
  applyRcShape,
  countryCodeOf,
  type DailyRcShape,
  EX006_MIN_INSTALL_DAY,
  EX007_MIN_MATCHES,
  EX013_MIN_MATCHES,
  falconProductIds,
  installDayAt,
  liveRcShape,
  variantFalconProduct,
  variantMissionDaily,
  variantRcShape,
  withMissionDaily,
} from '../config/ab-hooks';
import type { DailyRewardConfig } from '../config/keys/daily-reward.schema';
import type { MissionRcTable } from '../config/keys/economy.schema';
import type { SubscriptionsConfig } from '../config/keys/subscriptions.schema';
import { ClockService } from '../clock/clock.service';
import { AnalyticsExposureService } from '../analytics/analytics-exposure.service';
import { User } from '../user/schemas/user.schema';
import { AbExclusionsService } from './ab-exclusions.service';

/** The arm a hook applied: the variant id (control included) for EV-039. */
export interface AbArm<T> {
  variant: string;
  value: T;
}

/**
 * BF16 (Maulik §70 item 4, §79 item 2.2): server-side arms of EX-006, EX-007
 * and EX-013 (A/B Testing › Specs). Every hook:
 * - is sticky per Captain (deterministic hash on the account id, AbService);
 * - never changes a running term: EX-006 reads the registry active at the
 *   week start, EX-007 at the mission day start (`AbService.assignmentAt`);
 *   a pause, stop or ramp-down stops new assignments at once, and a Captain
 *   already in an arm (exposed) finishes the term on it (Maulik §83 #3);
 *   EX-013 changes only what is offered, never a held subscription;
 * - applies the Specs audience / exclusions, else control without exposure;
 * - falls back to control on any read failure or a value that does not fit
 *   the live config (A/B Architecture fail-safe);
 * - leaves the exposure to the caller, at the Specs exposure point
 *   (`expose*`; EV-039 once per Captain per test).
 */
@Injectable()
export class AbHooksService {
  private readonly logger = new Logger(AbHooksService.name);

  constructor(
    private readonly ab: AbService,
    private readonly clock: ClockService,
    private readonly exposures: AnalyticsExposureService,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly exclusions: AbExclusionsService,
  ) {}

  // ------------------------------------------------------------ EX-006

  /**
   * EX-006 "Daily Reward RC split": the Day 1 / Day 4 RC of the Captain's week
   * that starts at `weekStart`, or null (not in the test: control, no
   * exposure). Audience: actives with calendar access; excluded: new installs
   * before D3, judged at the week start so the week never changes.
   */
  async dailyShape(
    userId: string,
    weekStart: Date,
    cfg: DailyRewardConfig,
  ): Promise<AbArm<DailyRcShape> | null> {
    try {
      const live = liveRcShape(cfg);
      if (!live) return null;
      const t = await this.termArm(userId, AB_DAILY_SHAPE_EXP, weekStart);
      if (!t) return null;
      const a = t.arm;
      const { createdAt } = await this.facts(userId);
      if (
        !createdAt ||
        installDayAt(createdAt, weekStart, (d) => this.clock.dayKey(d)) <
          EX006_MIN_INSTALL_DAY
      ) {
        return null;
      }
      const shape =
        Object.keys(a.params).length === 0
          ? live
          : variantRcShape(a.params[AB_HOOK_PARAMS[AB_DAILY_SHAPE_EXP]], live);
      return shape ? { variant: a.variant, value: shape } : null;
    } catch {
      return null;
    }
  }

  /** The `daily_reward` fixed days the Captain's week uses, and the arm. */
  async dailyRewardFor(
    userId: string,
    weekStart: Date,
    cfg: DailyRewardConfig,
  ): Promise<{ config: DailyRewardConfig; arm: AbArm<DailyRcShape> | null }> {
    const arm = await this.dailyShape(userId, weekStart, cfg);
    return { config: arm ? applyRcShape(cfg, arm.value) : cfg, arm };
  }

  /** EX-006 exposure: `daily_bonus_claim` day 1 (EV-011). */
  exposeDailyShape(userId: string, variant: string): Promise<boolean> {
    return this.exposures.exposeOnce(userId, AB_DAILY_SHAPE_EXP, variant);
  }

  // ------------------------------------------------------------ EX-007

  /**
   * EX-007 "Daily mission RC premium": the mission RC table for the mission
   * day starting at `dayStart`, with the arm (null = not in the test).
   * Audience Match-10+ (completed matches). Excluded (Specs, Ashish
   * 2026-11-27): test accounts and cheat-flagged Captains (open Anti-Cheat
   * review flag, or a voided match or suspension in the last 30 days), judged
   * at assignment: a Captain already exposed keeps the arm. Weekly RC never
   * changes.
   */
  async missionTable(
    userId: string,
    dayStart: Date,
    table: MissionRcTable,
  ): Promise<{ table: MissionRcTable; arm: AbArm<MissionRcTable> | null }> {
    const control = { table, arm: null };
    try {
      const t = await this.termArm(userId, AB_MISSION_RC_EXP, dayStart);
      if (!t) return control;
      const a = t.arm;
      if (!t.exposed) {
        const f = await this.facts(userId);
        if (f.testAccount || f.completedMatches < EX007_MIN_MATCHES) {
          return control;
        }
        if (await this.exclusions.cheatFlagged(userId, this.clock.now())) {
          return control;
        }
      }
      if (Object.keys(a.params).length === 0) {
        return { table, arm: { variant: a.variant, value: table } };
      }
      const daily = variantMissionDaily(
        a.params[AB_HOOK_PARAMS[AB_MISSION_RC_EXP]],
      );
      if (!daily) return control;
      const next = withMissionDaily(table, daily);
      return { table: next, arm: { variant: a.variant, value: next } };
    } catch {
      return control;
    }
  }

  /** EX-007 exposure: `mission_event` action=assigned (EV-010). */
  exposeMissionAssigned(userId: string, variant: string): Promise<boolean> {
    return this.exposures.exposeOnce(userId, AB_MISSION_RC_EXP, variant);
  }

  // ------------------------------------------------- term-based arms

  /**
   * The Captain's arm in a term-based test (EX-006 week, EX-007 day) for the
   * term starting at `termStart`, read from the registry active then. A
   * Captain not yet exposed also needs the same arm in the live registry, so
   * a pause, stop or ramp-down stops new assignments at once; an exposed
   * Captain finishes the term on the arm and gets control from the next term
   * (Maulik §83 #3).
   */
  private async termArm(
    userId: string,
    expId: string,
    termStart: Date,
  ): Promise<{
    arm: NonNullable<Awaited<ReturnType<AbService['assignmentAt']>>>;
    exposed: boolean;
  } | null> {
    const now = this.clock.now();
    const arm = await this.ab.assignmentAt(userId, expId, termStart, now);
    if (!arm) return null;
    const exposed = !!(await this.exposures.exposureOf(userId, expId));
    if (exposed || termStart.getTime() >= now.getTime()) {
      return { arm, exposed };
    }
    const live = await this.ab.assignmentAt(userId, expId, now, now);
    return live && live.variant === arm.variant ? { arm, exposed } : null;
  }

  // ------------------------------------------------------------ EX-013

  /**
   * EX-013 "Falcon Vault price": the Play product the Falcon Vault is offered
   * as to this Captain, or null (not in the test: the live Falcon product).
   * Fence EG + MA (the client's store country), audience Match-15+.
   * Excluded (Specs, Ashish 2026-11-27): current or past Falcon Vault
   * subscribers; VIP and Royal Vault holders stay in. A Captain already
   * exposed keeps the arm (so a B subscriber is offered B again).
   */
  async falconProduct(
    userId: string,
    input: {
      country: unknown;
      cfg: SubscriptionsConfig;
      /** The Captain holds or has ever held the Falcon Vault. */
      falconEver: boolean;
    },
  ): Promise<AbArm<string> | null> {
    try {
      const now = this.clock.now();
      const a = await this.ab.assignmentAt(
        userId,
        AB_FALCON_PRICE_EXP,
        now,
        now,
        { country: countryCodeOf(input.country) },
      );
      if (!a) return null;
      const exposed = await this.exposures.exposureOf(
        userId,
        AB_FALCON_PRICE_EXP,
      );
      if (!exposed) {
        if (input.falconEver) return null;
        if ((await this.facts(userId)).completedMatches < EX013_MIN_MATCHES) {
          return null;
        }
      }
      const productId =
        Object.keys(a.params).length === 0
          ? (falconProductIds(input.cfg)[0] ?? null)
          : variantFalconProduct(
              a.params[AB_HOOK_PARAMS[AB_FALCON_PRICE_EXP]],
              input.cfg,
            );
      return productId ? { variant: a.variant, value: productId } : null;
    } catch {
      return null;
    }
  }

  /**
   * EX-013 exposure: the first render of a Falcon Vault price on any surface,
   * the Vaults page (`store_view` surface=house, EV-012) or the lobby offer
   * card (LOB-06a).
   */
  exposeFalconPrice(userId: string, variant: string): Promise<boolean> {
    return this.exposures.exposeOnce(userId, AB_FALCON_PRICE_EXP, variant);
  }

  /**
   * BF16 (Maulik §84): a subscription purchase by a Captain exposed in
   * EX-013. Marks the buyer; a store-country mismatch flags the exposure
   * `country_mismatch` (left out of the analysis). The arm never changes.
   * One alert (error log, no personal data) when the mismatch share of
   * EX-013 buyers first goes above 2 %. Never throws.
   */
  async noteFalconPurchase(
    userId: string,
    input: { countryMismatch: boolean },
  ): Promise<void> {
    const r = await this.exposures.notePurchase(
      userId,
      AB_FALCON_PRICE_EXP,
      input.countryMismatch ? EX013_COUNTRY_MISMATCH : undefined,
    );
    if (!r.bought && !r.flagged) return;
    const now = await this.exposures.flagCounts(
      AB_FALCON_PRICE_EXP,
      EX013_COUNTRY_MISMATCH,
    );
    if (!now) return;
    const before = {
      buyers: now.buyers - (r.bought ? 1 : 0),
      flagged: now.flagged - (r.flagged ? 1 : 0),
    };
    if (ex013MismatchAlert(now) && !ex013MismatchAlert(before)) {
      this.logger.error(
        `EX-013 store-country mismatch above 2 % of buyers: ${now.flagged} / ${now.buyers}`,
      );
    }
  }

  // ------------------------------------------------------------ helpers

  private async facts(userId: string): Promise<{
    createdAt: Date | null;
    completedMatches: number;
    testAccount: boolean;
  }> {
    if (!Types.ObjectId.isValid(userId)) {
      return { createdAt: null, completedMatches: 0, testAccount: false };
    }
    const u = await this.users
      .findById(userId, { createdAt: 1, completedMatches: 1, isTestAccount: 1 })
      .lean<{
        createdAt?: Date;
        completedMatches?: number;
        isTestAccount?: boolean;
      }>();
    return {
      createdAt: u?.createdAt ? new Date(u.createdAt) : null,
      completedMatches: u?.completedMatches ?? 0,
      // QA test account flag (`users.isTestAccount`, M26c).
      testAccount: u?.isTestAccount === true,
    };
  }
}
