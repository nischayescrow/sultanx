import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { RemoteConfigService } from './config.service';
import { abFreezeIssue } from './ab-governance';
import {
  AB_BUCKETS,
  AB_DAILY_SHAPE_EXP,
  AB_DEFAULTS,
  AB_ELIM_POSITION_MULT_PARAM,
  AB_FALCON_PRICE_EXP,
  AB_HOOK_PARAMS,
  AB_LAYER_SALT,
  AB_LIVE_STATES,
  type AbConfig,
  type AbExperiment,
  type AbVariant,
} from './keys/ab.schema';
import { liveRcShape, variantFalconProduct, variantRcShape } from './ab-hooks';

/**
 * Global long-term holdout (Layers sheet GH): 5 % of all users, sticky
 * forever, excluded from every experiment. Constants, not config: changing
 * either would reshuffle the holdout.
 */
export const AB_GLOBAL_HOLDOUT_SALT = 'global_holdout_2026';
export const AB_GLOBAL_HOLDOUT_BUCKETS = 500;

/**
 * Two independent buckets in [0, 10,000) from one SHA-256 of `input`: the
 * first decides whether the unit is in the test (ramp), the second picks
 * the variant, so raising traffic adds units without moving existing ones.
 */
export function abBuckets(input: string): [inTest: number, pick: number] {
  const digest = createHash('sha256').update(input).digest();
  return [
    digest.readUInt32BE(0) % AB_BUCKETS,
    digest.readUInt32BE(4) % AB_BUCKETS,
  ];
}

export function inGlobalHoldout(userId: string): boolean {
  return (
    abBuckets(`${userId}${AB_GLOBAL_HOLDOUT_SALT}`)[0] <
    AB_GLOBAL_HOLDOUT_BUCKETS
  );
}

/** The variant whose cumulative weight range holds `pick`. */
export function pickVariant(variants: AbVariant[], pick: number): AbVariant {
  let upper = 0;
  for (const v of variants) {
    upper += v.weight_bp;
    if (pick < upper) return v;
  }
  return variants[variants.length - 1];
}

/**
 * Assignment input. There is no age or minor flag (Legal #8: every Captain
 * gets the same game; Surfacing #17), so no layer filters by age (M25 Q6).
 */
export interface AbUnitContext {
  /** SOFT_LAUNCH=true: Elimination multiplier params may be served (EL-R15). */
  softLaunch: boolean;
  /**
   * The Captain's country (ISO alpha-2) when the hook knows it (BF16 EX-013).
   * A geo-fenced test assigns only units whose country is in its fence; with
   * no country, never.
   */
  country?: string | null;
}

export interface AbAssignment {
  variant: string;
  /** Overrides as `<key>.<path>` → value; empty for control and while paused. */
  params: Record<string, unknown>;
  /** Paused (kill switch): the unit stays assigned but gets control. */
  paused: boolean;
}

/** Variant of one experiment for one unit, or null when not in the test. */
export function assignUnit(
  exp: AbExperiment,
  unitId: string,
  ctx: AbUnitContext,
): AbAssignment | null {
  if (!AB_LIVE_STATES.has(exp.state)) return null;
  if (exp.geos && !(ctx.country && exp.geos.includes(ctx.country))) {
    return null;
  }
  const [inTest, pick] = abBuckets(
    `${unitId}${AB_LAYER_SALT[exp.layer]}${exp.exp_id}`,
  );
  if (inTest >= exp.traffic_bp) return null;

  const variant = pickVariant(exp.variants, pick);
  const paused = exp.state === 'paused';
  const params: Record<string, unknown> = {};
  if (!paused) {
    for (const [path, value] of Object.entries(variant.params)) {
      if (path === AB_ELIM_POSITION_MULT_PARAM && !ctx.softLaunch) continue;
      params[path] = value;
    }
  }
  return { variant: variant.id, params, paused };
}

export interface AbUserAssignments {
  /** Version of the `ab` key the assignment was computed from. */
  registry_version: number;
  /** True for the global holdout: no experiment, no params. */
  holdout: boolean;
  experiments: Record<string, AbAssignment>;
}

/** Every user-unit experiment the user is in (GH check first). */
export function assignUser(
  ab: AbConfig,
  version: number,
  userId: string,
  ctx: AbUnitContext,
): AbUserAssignments {
  if (inGlobalHoldout(userId)) {
    return { registry_version: version, holdout: true, experiments: {} };
  }
  const experiments: Record<string, AbAssignment> = {};
  for (const exp of ab.experiments) {
    if (exp.unit !== 'user') continue;
    const assignment = assignUnit(exp, userId, ctx);
    if (assignment) experiments[exp.exp_id] = assignment;
  }
  return { registry_version: version, holdout: false, experiments };
}

/**
 * Server-side A/B assignment (P1 T37, A/B_Testing Architecture): GH check →
 * layer salt → deterministic hash → variant. Stateless; the registry is the
 * versioned `ab` config key, so a client cannot pick its own variant.
 */
@Injectable()
export class AbService implements OnModuleInit {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly env: ConfigService,
  ) {}

  onModuleInit(): void {
    this.config.registerGuard('ab', (next) => {
      if (this.softLaunch()) return;
      const exp = next.experiments.find(
        (e) =>
          AB_LIVE_STATES.has(e.state) &&
          e.variants.some((v) => AB_ELIM_POSITION_MULT_PARAM in v.params),
      );
      if (exp) {
        throw new BadRequestException({
          message: `${exp.exp_id}: Elimination position multipliers can only be tested in soft launch (EL-R15)`,
          code: 'AB_SOFT_LAUNCH_ONLY',
        });
      }
    });
    // A/B Freeze windows are calendar-enforced in the ramp API (M26 §65 M4).
    this.config.registerGuard('ab', async (next, current, at) => {
      const cal = await this.config.get('calendar_windows');
      const issue = abFreezeIssue(next, current, cal, at);
      if (issue) {
        throw new BadRequestException({
          message: issue,
          code: 'AB_FREEZE_WINDOW',
        });
      }
    });
    // BF16: a hooked test runs only with variant values its hook can apply
    // to the live config (else every Captain would silently get control).
    this.config.registerGuard('ab', async (next) => {
      const issue = await this.hookValueIssue(next);
      if (issue) {
        throw new BadRequestException({
          message: issue,
          code: 'AB_HOOK_VALUE',
        });
      }
    });
  }

  /** Why a live BF16 test's variant cannot be applied to the live config, or null. */
  async hookValueIssue(next: AbConfig): Promise<string | null> {
    const live = (id: string) =>
      next.experiments.find(
        (e) => e.exp_id === id && AB_LIVE_STATES.has(e.state),
      );
    const values = (e: AbExperiment) =>
      e.variants
        .filter((v) => !v.control)
        .map((v) => v.params[AB_HOOK_PARAMS[e.exp_id]]);

    const shapeExp = live(AB_DAILY_SHAPE_EXP);
    if (shapeExp) {
      const daily = liveRcShape(await this.config.get('daily_reward'));
      if (!daily) {
        return `${AB_DAILY_SHAPE_EXP}: Day 1 and Day 4 must both be RC days in daily_reward`;
      }
      if (values(shapeExp).some((v) => !variantRcShape(v, daily))) {
        return `${AB_DAILY_SHAPE_EXP}: each shape keeps the weekly ${daily.day1 + daily.day4} RC on Day 1 + Day 4 (faucet fixed)`;
      }
    }
    const priceExp = live(AB_FALCON_PRICE_EXP);
    if (priceExp) {
      const subs = await this.config.get('subscriptions');
      const bad = values(priceExp).find((v) => !variantFalconProduct(v, subs));
      if (bad !== undefined) {
        return `${AB_FALCON_PRICE_EXP}: ${String(bad)} is not an enabled Falcon product in subscriptions (add it to alt_products once it exists in Play Console)`;
      }
    }
    return null;
  }

  softLaunch(): boolean {
    return this.env.get<string>('SOFT_LAUNCH') === 'true';
  }

  /** The user's experiments and params (`GET /config/experiments`). */
  async assignmentsFor(userId: string): Promise<AbUserAssignments> {
    const ab = await this.config.getActive('ab');
    return assignUser(ab.payload, ab.version, userId, {
      softLaunch: this.softLaunch(),
    });
  }

  /**
   * The value a live experiment gives this user for one server param
   * (`<key>.<field>`, e.g. `store.souk_catalog_enabled` for EX-026), or
   * undefined: not in a test, control, paused, global holdout, or the
   * registry could not be read (fail-safe = control, A/B Architecture).
   * A param is owned by at most one live experiment (registry rule).
   */
  async paramFor(userId: string, path: string): Promise<unknown> {
    let assigned: AbUserAssignments;
    try {
      assigned = await this.assignmentsFor(userId);
    } catch {
      return undefined;
    }
    for (const a of Object.values(assigned.experiments)) {
      if (Object.prototype.hasOwnProperty.call(a.params, path)) {
        return a.params[path];
      }
    }
    return undefined;
  }

  /**
   * This user's live, unpaused assignment in one user-unit experiment, or
   * null: not in the test, paused (control), global holdout, or the registry
   * could not be read. Null means control and no exposure (A/B Architecture:
   * config-fetch failure → no exposure).
   */
  async experimentFor(
    userId: string,
    expId: string,
  ): Promise<AbAssignment | null> {
    let assigned: AbUserAssignments;
    try {
      assigned = await this.assignmentsFor(userId);
    } catch {
      return null;
    }
    const a = assigned.experiments[expId];
    return a && !a.paused ? a : null;
  }

  /**
   * True when this user is in the global holdout (GH) while a user-unit
   * experiment runs unpaused: the holdout gets its exposure at the same point
   * as the arms, with variant `holdout` (Ashish M25 QC on EX-036). False when
   * the registry cannot be read (no exposure, A/B Architecture).
   */
  async holdoutFor(userId: string, expId: string): Promise<boolean> {
    if (!inGlobalHoldout(userId)) return false;
    try {
      const ab = await this.config.getActive('ab');
      const exp = ab.payload.experiments.find((e) => e.exp_id === expId);
      return exp?.unit === 'user' && exp.state === 'running';
    } catch {
      return false;
    }
  }

  /**
   * BF16: this user's unpaused arm of a user-unit test under the registry
   * that was active at `at` (the start of the term the arm decides: the
   * Daily Reward week, the mission day). A test started, ramped, paused or
   * stopped mid-term changes nothing until the next term ("never mid-term
   * changes", Maulik §70 item 4). `at` at or after `now` = the live registry.
   * Null = control: not in the test, global holdout, paused or unknown.
   */
  async assignmentAt(
    userId: string,
    expId: string,
    at: Date,
    now: Date,
    ctx: { country?: string | null } = {},
  ): Promise<AbAssignment | null> {
    if (inGlobalHoldout(userId)) return null;
    let ab: AbConfig;
    try {
      ab = await this.registryAt(at, now);
    } catch {
      return null;
    }
    const exp = ab.experiments.find((e) => e.exp_id === expId);
    if (!exp || exp.unit !== 'user') return null;
    const a = assignUnit(exp, userId, {
      softLaunch: this.softLaunch(),
      country: ctx.country ?? null,
    });
    return a && !a.paused ? a : null;
  }

  private readonly registryCache = new Map<number, AbConfig>();

  /**
   * The `ab` registry that was active at `at`, from the key's version
   * history (activated at or before `at`, not retired by then). No version
   * found (before the first one, or an interval a rollback overwrote) = no
   * tests. Past answers are cached: later activations cannot change them.
   */
  async registryAt(at: Date, now: Date): Promise<AbConfig> {
    const t = at.getTime();
    if (t >= now.getTime()) return (await this.config.getActive('ab')).payload;
    const cached = this.registryCache.get(t);
    if (cached) return cached;
    let found: AbConfig | null = null;
    for (let skip = 0; !found;) {
      const { rows, total } = await this.config.history('ab', {
        limit: 50,
        skip,
      });
      for (const r of rows) {
        const on = r.activatedAt ? new Date(r.activatedAt).getTime() : NaN;
        const off = r.retiredAt ? new Date(r.retiredAt).getTime() : Infinity;
        if (on <= t && off > t) {
          found = (await this.config.getVersion('ab', r.version)).payload;
          break;
        }
      }
      skip += rows.length;
      if (rows.length === 0 || skip >= total) break;
    }
    const registry = found ?? AB_DEFAULTS;
    if (this.registryCache.size >= 64) {
      this.registryCache.delete(this.registryCache.keys().next().value!);
    }
    this.registryCache.set(t, registry);
    return registry;
  }

  /** Variant of a room-unit experiment (e.g. Car Grab cadence, A/B R14). */
  async assignmentForUnit(
    expId: string,
    unitId: string,
  ): Promise<AbAssignment | null> {
    const ab = await this.config.get('ab');
    const exp = ab.experiments.find((e) => e.exp_id === expId);
    if (!exp) return null;
    return assignUnit(exp, unitId, { softLaunch: this.softLaunch() });
  }
}
