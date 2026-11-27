import { Injectable } from '@nestjs/common';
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
 *   EX-013 changes only what is offered, never a held subscription;
 * - applies the Specs audience / exclusions, else control without exposure;
 * - falls back to control on any read failure or a value that does not fit
 *   the live config (A/B Architecture fail-safe);
 * - leaves the exposure to the caller, at the Specs exposure point
 *   (`expose*`; EV-039 once per Captain per test).
 */
@Injectable()
export class AbHooksService {
  constructor(
    private readonly ab: AbService,
    private readonly clock: ClockService,
    private readonly exposures: AnalyticsExposureService,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  // ------------------------------------------------------------ EX-006

  /**
   * EX-006 "Daily Bonus shape": the Day 1 / Day 4 RC of the Captain's week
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
      const a = await this.ab.assignmentAt(
        userId,
        AB_DAILY_SHAPE_EXP,
        weekStart,
        this.clock.now(),
      );
      if (!a) return null;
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
   * Audience Match-10+ (completed matches). Weekly RC never changes.
   */
  async missionTable(
    userId: string,
    dayStart: Date,
    table: MissionRcTable,
  ): Promise<{ table: MissionRcTable; arm: AbArm<MissionRcTable> | null }> {
    const control = { table, arm: null };
    try {
      const a = await this.ab.assignmentAt(
        userId,
        AB_MISSION_RC_EXP,
        dayStart,
        this.clock.now(),
      );
      if (!a) return control;
      // TODO(BF16 · Ashish): "Cheat-flagged; faucet-capped accounts" are
      // excluded too; which flag / cap is not defined yet.
      if ((await this.facts(userId)).completedMatches < EX007_MIN_MATCHES) {
        return control;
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

  // ------------------------------------------------------------ EX-013

  /**
   * EX-013 "Falcon Vault price": the Play product the Falcon Vault is offered
   * as to this Captain, or null (not in the test: the live Falcon product).
   * Fence EG + MA (the client's store country), audience Match-15+, existing
   * subscribers excluded. A Captain already exposed keeps the arm (so a B
   * subscriber who comes back is offered B again).
   */
  async falconProduct(
    userId: string,
    input: {
      country: unknown;
      cfg: SubscriptionsConfig;
      /** The Captain holds any subscription now. */
      subscriber: boolean;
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
        if (input.subscriber) return null;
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

  /** EX-013 exposure: `store_view` surface=house (EV-012), the Vaults page. */
  exposeFalconPrice(userId: string, variant: string): Promise<boolean> {
    return this.exposures.exposeOnce(userId, AB_FALCON_PRICE_EXP, variant);
  }

  // ------------------------------------------------------------ helpers

  private async facts(
    userId: string,
  ): Promise<{ createdAt: Date | null; completedMatches: number }> {
    if (!Types.ObjectId.isValid(userId)) {
      return { createdAt: null, completedMatches: 0 };
    }
    const u = await this.users
      .findById(userId, { createdAt: 1, completedMatches: 1 })
      .lean<{ createdAt?: Date; completedMatches?: number }>();
    return {
      createdAt: u?.createdAt ? new Date(u.createdAt) : null,
      completedMatches: u?.completedMatches ?? 0,
    };
  }
}
