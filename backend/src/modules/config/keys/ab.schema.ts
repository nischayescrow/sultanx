import * as z from 'zod';
import {
  LOBBY_DEFAULTS,
  LOBBY_FORBIDDEN_KEYS,
  lobbySchema,
} from './lobby.schema';
import { CAR_GRAB_DEFAULTS, carGrabSchema } from './club.schema';
import { flagsSchema } from './flags.schema';
import { IAP_PRODUCT_ID } from './iap.schema';

/** P1 T37: a unit's bucket is hash(...) mod 10,000 (1 bucket = 0.01 %). */
export const AB_BUCKETS = 10_000;

/** A/B_Testing Layers sheet. */
export const AB_LAYERS = [
  'LY-01',
  'LY-02',
  'LY-03',
  'LY-04',
  'LY-05',
  'LY-06',
] as const;
export type AbLayer = (typeof AB_LAYERS)[number];

/** Salt rule: the hash input is `unit_id + prefix + exp_id` (Layers sheet). */
export const AB_LAYER_SALT: Readonly<Record<AbLayer, string>> = {
  'LY-01': 'ly01_',
  'LY-02': 'ly02_',
  'LY-03': 'ly03_',
  'LY-04': 'ly04_',
  'LY-05': 'ly05_',
  'LY-06': 'ly06_',
};

/** Max traffic per experiment, in buckets (Layers sheet "Traffic %"). */
export const AB_LAYER_MAX_TRAFFIC: Readonly<Record<AbLayer, number>> = {
  'LY-01': AB_BUCKETS,
  'LY-02': 4_000,
  'LY-03': 5_000,
  'LY-04': 8_000,
  'LY-05': AB_BUCKETS,
  'LY-06': 5_000,
};

/** Layers that run one experiment at a time (FTUE, economy, matchmaking). */
export const AB_EXCLUSIVE_LAYERS: ReadonlySet<AbLayer> = new Set([
  'LY-01',
  'LY-02',
  'LY-06',
]);

/** Experiment registry states (Data Model); only running/paused assign units. */
export const AB_STATES = [
  'draft',
  'review',
  'approved',
  'running',
  'paused',
  'concluded',
  'rolled_out',
] as const;
export type AbState = (typeof AB_STATES)[number];
/** A/B Governance sheet: Low / Medium / High. */
export const AB_RISK_TIERS = ['low', 'medium', 'high'] as const;

export const AB_LIVE_STATES: ReadonlySet<AbState> = new Set([
  'running',
  'paused',
]);

/**
 * Config keys a variant may override, as `<key>.<field path>`. Not listed
 * (so never targetable): `scoring` (locked, A/B R4), `rank`, `prosperity`
 * (index uniformity, A/B R4), `season_calendar` and `ab` itself. Reward and
 * rate values are not config keys at all (LC-R2, plan T37), except the three
 * exact BF16 params of `AB_HOOK_PARAMS` (`daily_reward`, `economy`,
 * `subscriptions`: one field each, A/B Specs EX-006 / 007 / 013).
 */
export const AB_TARGET_KEYS = {
  lobby: { schema: lobbySchema, defaults: LOBBY_DEFAULTS },
  club_car_grab: { schema: carGrabSchema, defaults: CAR_GRAB_DEFAULTS },
  flags: { schema: flagsSchema, defaults: {} as Record<string, boolean> },
  /**
   * M25 EX-026 "Souk Catalog tab" (LY-03): only the Catalog switch. No price
   * or other `store` field is targetable (A/B R4, LC-R2). Applied per player
   * by the Store front (`AbService.paramFor`); the live `store` key stays the
   * default for everyone else.
   */
  store: {
    schema: z.strictObject({
      souk_catalog_enabled: z.boolean(),
      /** EX-037: NT-015 timing for 7-day rentals (A T-24h live rule). */
      rental_notice_7d: z.enum(['t24h', 't6h', 'both']),
    }),
    defaults: {
      souk_catalog_enabled: true,
      rental_notice_7d: 't24h' as 't24h' | 't6h' | 'both',
    },
  },
  /**
   * EX-036 "2/day cap vs 1/day" (LY-05): only the daily marketing cap, and
   * only tighter than the guardrail (the panel never loosens a cap).
   */
  notif_guardrails: {
    schema: z.strictObject({ daily_cap: z.number().int().min(1).max(2) }),
    defaults: { daily_cap: 2 },
  },
  /**
   * BF16 EX-006 "Daily Bonus shape" (LY-02): only the RC of Day 1 and Day 4
   * (Specs: A 150 / 200, B 175 / 175). The weekly total stays the live one
   * (Backlog guardrail "faucet total (fixed 350)"), checked when the test
   * starts and again by the hook. Exact path only (`AB_HOOK_PARAMS`).
   */
  daily_reward: {
    schema: z.strictObject({
      bonus_rc_shape: z.strictObject({
        day1: z.number().int().min(1).max(100_000),
        day4: z.number().int().min(1).max(100_000),
      }),
    }),
    defaults: { bonus_rc_shape: { day1: 150, day4: 200 } },
  },
  /**
   * BF16 EX-007 "Daily mission RC premium" (LY-02): only the daily row of the
   * mission RC table (Specs: A 15 / 20 / 35, B 15 / 25 / 35). Weekly RC and
   * every other `economy` value stay untargetable.
   */
  economy: {
    schema: z.strictObject({
      mission_rc_table: z.strictObject({
        daily: z.strictObject({
          easy: z.number().int().min(0).max(100_000),
          medium: z.number().int().min(0).max(100_000),
          hard: z.number().int().min(0).max(100_000),
        }),
      }),
    }),
    defaults: {
      mission_rc_table: { daily: { easy: 15, medium: 20, hard: 35 } },
    },
  },
  /**
   * BF16 EX-013 "Falcon Vault price" (LY-03 pricing): which Play product the
   * Falcon Vault is sold as. The value must be the Falcon product or one of
   * its `subscriptions.alt_products` (checked when the test starts and by the
   * hook); both map to the same vault (A/B Compliance: real store SKU pairs).
   */
  subscriptions: {
    schema: z.strictObject({
      falcon_product: z.string().regex(IAP_PRODUCT_ID),
    }),
    defaults: { falcon_product: 'falcon_vault' },
  },
} as const;

/**
 * BF16 (Maulik §70 item 4): the server param each hooked test reads. Only
 * that exact path may be set, only by that experiment, and every non-control
 * variant sets it (and nothing else), so the hook is the one place a variant
 * acts. EX-007's hook is built but the test stays in `AB_AWAITING_HOOKS`
 * (mission RC is not paid from the table yet; see there).
 */
export const AB_DAILY_SHAPE_EXP = 'EX-006';
export const AB_MISSION_RC_EXP = 'EX-007';
export const AB_FALCON_PRICE_EXP = 'EX-013';
export const AB_HOOK_PARAMS: Readonly<Record<string, string>> = {
  [AB_DAILY_SHAPE_EXP]: 'daily_reward.bonus_rc_shape',
  [AB_MISSION_RC_EXP]: 'economy.mission_rc_table.daily',
  [AB_FALCON_PRICE_EXP]: 'subscriptions.falcon_product',
};
/** Layer of each hooked test (A/B Testing › Specs); all are user-unit. */
export const AB_HOOK_LAYERS: Readonly<Record<string, AbLayer>> = {
  [AB_DAILY_SHAPE_EXP]: 'LY-02',
  [AB_MISSION_RC_EXP]: 'LY-02',
  [AB_FALCON_PRICE_EXP]: 'LY-03',
};
/**
 * Tests whose hook passes the Captain's country into assignment, so their
 * geo fence is applied (EX-013 Specs "EG+MA only"). Other geo-fenced tests
 * still cannot run.
 */
export const AB_GEO_HOOKED_EXPS: ReadonlySet<string> = new Set([
  AB_FALCON_PRICE_EXP,
]);

/**
 * Notifications EX-02…09 = AB Testing EX-031…038 (LY-05, AB #19). Server
 * hooks: EX-036 (cap) and EX-037 (NT-015 timing); EX-034 / 035 (NT-010 /
 * NT-023 copy) run on admin campaigns with `exp_id` (PC-1 BF14). EX-033
 * (NT-004 existence, M19 holdout) and EX-038 (Ramadan windows) are listed
 * only: never run. EX-031 / 032 (NT-001 time / copy) run since BF17: the
 * server plans the NT-001 local notification per arm (`notif-local`).
 */
export const AB_NOTIF_CAP_EXP = 'EX-036';
/** EV-039 variant logged for the global holdout (GH) at an exposure point. */
export const AB_HOLDOUT_VARIANT = 'holdout';
export const AB_NOTIF_CAP_PARAM = 'notif_guardrails.daily_cap';
export const AB_RENTAL_NOTICE_EXP = 'EX-037';
export const AB_RENTAL_NOTICE_PARAM = 'store.rental_notice_7d';
/**
 * BF17: NT-001 send time (EX-031: A 20:00 local, B player-typical hour) and
 * copy (EX-032: A plain, B week progress). The arm is the variant id, so
 * both must be user-unit LY-05 tests with exactly A (control) and B.
 */
export const AB_NT001_EXPS: ReadonlySet<string> = new Set(['EX-031', 'EX-032']);
export const AB_LISTED_ONLY: ReadonlySet<string> = new Set([
  'EX-033',
  'EX-038',
]);

/**
 * Listed only until their hooks exist, so the admin panel cannot start a
 * test while nothing applies its variant:
 * - M26 (Maulik §65 M5) / BF16: EX-006 (daily calendar) and EX-013 (Falcon
 *   price) left once their hooks were built (BF16). EX-007 keeps waiting: its
 *   hook (`economy.mission_rc_table.daily` on the Missions board and in
 *   `MissionRewardService`) is built, but no claim pays mission RC from the
 *   table yet (the claim pays the mission's legacy reward; G06 paused), so
 *   the variant would only change a label. EX-010 (rental curve) is March.
 * - BF26 wave 1 (Maulik §78 / §79 item 1; BF26 on hold): EX-002 FTU-03
 *   preselection, EX-001 FTUE ladder, EX-017 Car Grab cadence, EX-005 MMR
 *   band, EX-011 drop hour. Each leaves only once its hook is built and tested.
 */
export const AB_AWAITING_HOOKS: ReadonlySet<string> = new Set([
  'EX-007',
  'EX-010',
  'EX-002',
  'EX-001',
  'EX-017',
  'EX-005',
  'EX-011',
]);

/** Param the EX-010 hook should read (proposal, docs/status/PC2.md § M26); BF16 params are `AB_HOOK_PARAMS`. */
export const AB_PENDING_HOOK_PARAMS: Readonly<Record<string, string>> = {
  'EX-010': 'store.rentals.prices',
};

/**
 * LY-03 pricing tests (Backlog: EX-009 car price band, EX-010 rental curve,
 * EX-013 Falcon price). Layers sheet: pricing at most 40 % of traffic (other
 * LY-03 tests 50 %) and a geo fence.
 */
export const AB_PRICING_EXPS: ReadonlySet<string> = new Set([
  'EX-009',
  'EX-010',
  'EX-013',
]);
export const AB_PRICING_MAX_TRAFFIC = 4_000;
/** GCC geos: pricing tests never run there (EX-013 "GCC excluded by geo"). */
export const AB_GCC_GEOS: ReadonlySet<string> = new Set([
  'AE',
  'SA',
  'KW',
  'QA',
  'BH',
  'OM',
]);
/** EX-013 Specs: "EG+MA only". */
export const AB_EX013_GEOS: ReadonlySet<string> = new Set(['EG', 'MA']);

/** EX-026: the per-player Souk Catalog switch (Store Design #24). */
export const AB_SOUK_CATALOG_PARAM = 'store.souk_catalog_enabled';

/** Client-only display params (FTUE, UI copy): `client.<path>`. */
export const AB_CLIENT_NAMESPACE = 'client';

/**
 * The one scoring-adjacent param (EL-R15, A/B R5): Elimination position
 * multipliers in %, 1st..5th. Accepted and served only while
 * SOFT_LAUNCH=true (checked by AbService); frozen at global launch.
 */
export const AB_ELIM_POSITION_MULT_PARAM =
  'elimination.position_multiplier_pct';
const elimPositionMult = z.array(z.number().int().min(0).max(100)).length(5);

const SEGMENT = /^(?:[a-z][a-z0-9_]{0,63}|\d{1,3})$/;
const CLIENT_VALUE_MAX_CHARS = 4_000;

function setPath(root: unknown, segments: string[], value: unknown): unknown {
  const copy = structuredClone(root) as Record<string, unknown>;
  let node = copy;
  for (const seg of segments.slice(0, -1)) {
    const next = node[seg];
    if (!next || typeof next !== 'object') return undefined;
    node = next as Record<string, unknown>;
  }
  node[segments[segments.length - 1]] = value;
  return copy;
}

/** Why a variant param is not allowed, or null when it is. */
export function abParamError(path: string, value: unknown): string | null {
  const segments = path.split('.');
  if (segments.length < 2 || !segments.every((s) => SEGMENT.test(s))) {
    return 'param path is `<key>.<field>` in snake_case';
  }
  const [ns, ...rest] = segments;

  if (path === AB_ELIM_POSITION_MULT_PARAM) {
    return elimPositionMult.safeParse(value).success
      ? null
      : 'needs 5 whole percentages 0-100 (1st..5th)';
  }

  if (ns === AB_CLIENT_NAMESPACE) {
    // Client params are display-only; never scoring, XP, currency or prices.
    const banned = rest.find((s) =>
      s
        .split('_')
        .some(
          (t) =>
            LOBBY_FORBIDDEN_KEYS.has(t) ||
            /^(price|prices|pricing|rg|coins?)$/.test(t),
        ),
    );
    if (banned)
      return `client param "${banned}" touches scoring/economy (LC-R2)`;
    const size = JSON.stringify(value ?? null).length;
    return size <= CLIENT_VALUE_MAX_CHARS
      ? null
      : 'client param value is too large';
  }

  const target = AB_TARGET_KEYS[ns as keyof typeof AB_TARGET_KEYS];
  if (!target) {
    return `config key "${ns}" cannot be targeted by an experiment`;
  }
  const hookParam = Object.values(AB_HOOK_PARAMS).find(
    (p) => p.split('.')[0] === ns,
  );
  if (hookParam && path !== hookParam) {
    return `"${path}" cannot be targeted by an experiment: only ${hookParam} can be tested in ${ns} (BF16)`;
  }
  const next = setPath(target.defaults, rest, value);
  if (next === undefined) return `no field "${rest.join('.')}" in ${ns}`;
  const parsed = target.schema.safeParse(next);
  if (parsed.success) return null;
  return `invalid ${ns} override: ${parsed.error.issues[0]?.message ?? 'rejected'}`;
}

const variantSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  /** The control arm serves the live config (no params). */
  control: z.boolean(),
  weight_bp: z.number().int().min(0).max(AB_BUCKETS),
  params: z.record(z.string(), z.json()),
});

const experimentSchema = z
  .strictObject({
    exp_id: z.string().regex(/^EX-\d{3}$/, 'exp_id is EX-###'),
    name: z.string().trim().min(1).max(120),
    layer: z.enum(AB_LAYERS),
    /** Randomisation unit (A/B R14): room-level for Car Grab, else user. */
    unit: z.enum(['user', 'room']),
    state: z.enum(AB_STATES),
    /**
     * A/B Governance risk tier (Data Model `risk_tier`); High needs LEAD
     * approval to go live (admin decision 2026-10-22). Null = not set yet.
     */
    risk_tier: z.enum(AB_RISK_TIERS).nullable().default(null),
    /** Share of eligible units in the test (ramp), in buckets. */
    traffic_bp: z.number().int().min(0).max(AB_BUCKETS),
    /**
     * Geo fence (ISO 3166-1 alpha-2), null = every geo. Assignment applies
     * it only when the hook passes the Captain's country (BF16: EX-013,
     * `AB_GEO_HOOKED_EXPS`); any other fenced test cannot run (M26, Maulik
     * §65 M5).
     */
    geos: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .min(1)
      .max(250)
      .nullable()
      .default(null),
    variants: z.array(variantSchema).min(2).max(8),
  })
  .superRefine((exp, ctx) => {
    const runs = AB_LIVE_STATES.has(exp.state) || exp.state === 'rolled_out';
    if (AB_LISTED_ONLY.has(exp.exp_id) && runs) {
      ctx.addIssue({
        code: 'custom',
        path: ['state'],
        message: `${exp.exp_id} is listed only and never runs (AB Testing #19)`,
      });
    }
    if (AB_AWAITING_HOOKS.has(exp.exp_id) && runs) {
      ctx.addIssue({
        code: 'custom',
        path: ['state'],
        message: `${exp.exp_id} is listed only until its hook exists (PC-1 BF16 / BF26)`,
      });
    }
    if (AB_NT001_EXPS.has(exp.exp_id)) {
      const ids = exp.variants.map((v) => `${v.id}${v.control ? '*' : ''}`);
      if (
        exp.layer !== 'LY-05' ||
        exp.unit !== 'user' ||
        ids.sort().join(',') !== 'A*,B'
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants'],
          message: `${exp.exp_id} is a user-unit LY-05 test with arms A (control) and B (BF17)`,
        });
      }
    }
    const hookParam = AB_HOOK_PARAMS[exp.exp_id];
    if (hookParam) {
      // A draft may still lack the value; from review on every non-control
      // arm sets it, and never anything else.
      const bad = exp.variants.some(
        (v) =>
          !v.control &&
          (Object.keys(v.params).some((k) => k !== hookParam) ||
            (exp.state !== 'draft' && !(hookParam in v.params))),
      );
      if (
        exp.unit !== 'user' ||
        exp.layer !== AB_HOOK_LAYERS[exp.exp_id] ||
        bad
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants'],
          message: `${exp.exp_id} is a user-unit ${AB_HOOK_LAYERS[exp.exp_id]} test; every non-control variant sets ${hookParam} only (BF16)`,
        });
      }
    }
    exp.variants.forEach((v, i) => {
      for (const [id, param] of Object.entries(AB_HOOK_PARAMS)) {
        if (id !== exp.exp_id && param in v.params) {
          ctx.addIssue({
            code: 'custom',
            path: ['variants', i, 'params', param],
            message: `${param} is read for ${id} only (BF16)`,
          });
        }
      }
    });
    if (exp.traffic_bp > AB_LAYER_MAX_TRAFFIC[exp.layer]) {
      ctx.addIssue({
        code: 'custom',
        path: ['traffic_bp'],
        message: `${exp.layer} allows at most ${AB_LAYER_MAX_TRAFFIC[exp.layer]} buckets per test`,
      });
    }
    const pricing = exp.layer === 'LY-03' && AB_PRICING_EXPS.has(exp.exp_id);
    if (pricing && exp.traffic_bp > AB_PRICING_MAX_TRAFFIC) {
      ctx.addIssue({
        code: 'custom',
        path: ['traffic_bp'],
        message: `LY-03 pricing tests allow at most ${AB_PRICING_MAX_TRAFFIC} buckets`,
      });
    }
    if (exp.geos && new Set(exp.geos).size !== exp.geos.length) {
      ctx.addIssue({ code: 'custom', path: ['geos'], message: 'geos repeat' });
    }
    const gcc = (exp.geos ?? []).filter((g) => AB_GCC_GEOS.has(g));
    if (pricing && gcc.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['geos'],
        message: `pricing tests exclude GCC geos (${gcc.join(', ')})`,
      });
    }
    if (exp.exp_id === 'EX-013') {
      const outside = (exp.geos ?? []).filter((g) => !AB_EX013_GEOS.has(g));
      if (outside.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['geos'],
          message: `EX-013 runs in EG and MA only (not ${outside.join(', ')})`,
        });
      }
      if (exp.state !== 'draft' && !exp.geos) {
        ctx.addIssue({
          code: 'custom',
          path: ['geos'],
          message: 'EX-013 needs its geo fence (EG, MA) before review',
        });
      }
    }
    if (pricing && runs && !exp.geos) {
      ctx.addIssue({
        code: 'custom',
        path: ['geos'],
        message: 'a pricing test needs a geo fence to run',
      });
    }
    if (exp.geos && runs && !AB_GEO_HOOKED_EXPS.has(exp.exp_id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['state'],
        message:
          'geo-fenced tests cannot run yet: assignment does not filter by geo',
      });
    }
    const ids = exp.variants.map((v) => v.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['variants'],
        message: 'variant ids must be unique',
      });
    }
    const weights = exp.variants.reduce((sum, v) => sum + v.weight_bp, 0);
    if (weights !== AB_BUCKETS) {
      ctx.addIssue({
        code: 'custom',
        path: ['variants'],
        message: `variant weights must add up to ${AB_BUCKETS}`,
      });
    }
    const controls = exp.variants.filter((v) => v.control);
    if (controls.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['variants'],
        message: 'exactly one control variant',
      });
    }
    exp.variants.forEach((v, i) => {
      const paths = Object.keys(v.params);
      if (v.control && paths.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i, 'params'],
          message: 'the control serves the live config and has no params',
        });
      }
      for (const path of paths) {
        const err = abParamError(path, v.params[path]);
        if (err) {
          ctx.addIssue({
            code: 'custom',
            path: ['variants', i, 'params', path],
            message: err,
          });
        }
      }
    });
  });

export type AbExperiment = z.infer<typeof experimentSchema>;
export type AbVariant = AbExperiment['variants'][number];

/** Every param an experiment can set (union over its variants). */
export function abExperimentParams(exp: AbExperiment): string[] {
  return [...new Set(exp.variants.flatMap((v) => Object.keys(v.params)))];
}

/**
 * `ab` key: the experiment registry (P1 T37, A/B_Testing Layers + Data Model).
 * Assignment is server-side and deterministic (AbService); variant params
 * ride the config channel (SB-R7). Across live experiments a param is set
 * by at most one test, and exclusive layers hold one live test at a time.
 */
export const abSchema = z
  .strictObject({
    experiments: z.array(experimentSchema).max(100),
  })
  .superRefine((ab, ctx) => {
    const seen = new Set<string>();
    const liveByLayer = new Map<AbLayer, string>();
    const paramOwner = new Map<string, string>();
    ab.experiments.forEach((exp, i) => {
      if (seen.has(exp.exp_id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['experiments', i, 'exp_id'],
          message: 'duplicate exp_id',
        });
      }
      seen.add(exp.exp_id);
      if (!AB_LIVE_STATES.has(exp.state)) return;

      const other = liveByLayer.get(exp.layer);
      if (AB_EXCLUSIVE_LAYERS.has(exp.layer) && other) {
        ctx.addIssue({
          code: 'custom',
          path: ['experiments', i, 'state'],
          message: `${exp.layer} runs one test at a time (${other} is live)`,
        });
      }
      liveByLayer.set(exp.layer, exp.exp_id);

      for (const param of abExperimentParams(exp)) {
        const owner = paramOwner.get(param);
        if (owner) {
          ctx.addIssue({
            code: 'custom',
            path: ['experiments', i, 'variants'],
            message: `param ${param} is already tested by ${owner}`,
          });
        }
        paramOwner.set(param, exp.exp_id);
      }
    });
  });

export type AbConfig = z.infer<typeof abSchema>;

export const AB_DEFAULTS: AbConfig = { experiments: [] };
