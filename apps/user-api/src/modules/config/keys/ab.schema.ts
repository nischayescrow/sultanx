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
 * exact BF16 params of `AB_HOOK_PARAMS` (`daily_calendar`, `economy`,
 * `subscriptions`: one field each, A/B Specs EX-006 / 007 / 013).
 * `daily_calendar` is the A/B Specs namespace of the Daily Reward weekly
 * calendar (EX-006 "daily_calendar config", Ashish 2026-11-30 #16), not a
 * config key: the EX-006 hook applies it to the live `daily_reward` days.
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
      /** BF26 EX-011: the drop go-live hour in GST for a switchback arm. */
      drop_hour_gst: z.number().int().min(0).max(23),
    }),
    defaults: {
      souk_catalog_enabled: true,
      rental_notice_7d: 't24h' as 't24h' | 't6h' | 'both',
      drop_hour_gst: 20,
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
   * BF16 EX-006 "Daily Reward RC split" (LY-02): only the RC of Day 1 and
   * Day 4 (Specs: A 150 / 200, B 175 / 175). The weekly total stays the live
   * one (Backlog guardrail "faucet total (fixed 350)"), checked when the test
   * starts and again by the hook. Exact path only (`AB_HOOK_PARAMS`).
   * BF34a NEW-7: was `daily_reward.bonus_rc_shape` (`upgradeStoredAb`).
   */
  daily_calendar: {
    schema: z.strictObject({
      daily_rc: z.strictObject({
        day1: z.number().int().min(1).max(100_000),
        day4: z.number().int().min(1).max(100_000),
      }),
    }),
    defaults: { daily_rc: { day1: 150, day4: 200 } },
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
 * acts. EX-007 runs since the mission claim pays RC from the table (BF16,
 * Maulik §83 #2).
 */
export const AB_DAILY_SHAPE_EXP = 'EX-006';
export const AB_MISSION_RC_EXP = 'EX-007';
export const AB_FALCON_PRICE_EXP = 'EX-013';
export const AB_HOOK_PARAMS: Readonly<Record<string, string>> = {
  [AB_DAILY_SHAPE_EXP]: 'daily_calendar.daily_rc',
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
  // BF26 EX-005 (Maulik §90: "Ranked queues, EG + MA"): the matchmaking
  // search start passes the Captain's saved store country.
  'EX-005',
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
 * - M26 (Maulik §65 M5) / BF16: EX-006 (daily calendar), EX-007 (mission RC;
 *   the claim pays the table since Maulik §83 #2) and EX-013 (Falcon price)
 *   left once their hooks were built (BF16). EX-010 (rental curve) is March.
 * - BF26 wave 1 (Maulik §73 item 2, resumed §85): EX-002 FTU-03
 *   preselection, EX-001 FTUE ladder, EX-017 Car Grab cadence, EX-005 MMR
 *   band and EX-011 drop hour left once their hooks applied the variant.
 */
export const AB_AWAITING_HOOKS: ReadonlySet<string> = new Set([
  'EX-010',
  // BF26 (Maulik §85): EX-002 / 001 (Unity client), EX-017 (Drift Club),
  // EX-005 (matchmaking) and EX-011 (store drop, by `storeCountry`) left with
  // their hooks (ab-bf26.spec.ts).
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
/** BF26 EX-005 Specs (Maulik §90): "Ranked queues, EG + MA". */
export const AB_EX005_GEOS: ReadonlySet<string> = new Set(['EG', 'MA']);
/** BF26 EX-017 (Maulik §90): `grab_slot_frequency` range 3-5 (Lobby Config). */
export const AB_GRAB_FREQUENCY_RANGE = { min: 3, max: 5 } as const;

/** BF26 EX-011: the drop go-live hour of a switchback arm (GST). */
export const AB_DROP_HOUR_PARAM = 'store.drop_hour_gst';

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

/**
 * BF26 wave 1 client params (Unity reads them; the control arm sends none and
 * the client keeps its compiled-in default):
 * - EX-001 `client.ftue_ladder`: the FTU-12 beat matches Missions / Offers /
 *   Garage / Friends (A 10/15/20/25 = the client default, B 7/12/18/25). It
 *   moves only the FTUE beats; the Match-15 offer gate and the Match-20
 *   subscription card stay fixed (A/B Specs EX-001).
 * - EX-002 `client.ftu03_default_scheme`: the FTU-03 preselection (A Tap
 *   buttons = the client default, B Steering wheel; both stay switchable).
 */
export const AB_FTUE_LADDER_PARAM = 'client.ftue_ladder';
export const AB_FTU03_SCHEME_PARAM = 'client.ftu03_default_scheme';
export const AB_FTU03_SCHEMES = ['tap_buttons', 'steering_wheel'] as const;
const ftueLadder = z
  .array(z.number().int().min(1).max(100))
  .length(4)
  .refine((l) => l.every((m, i) => i === 0 || m > l[i - 1]));
const AB_CLIENT_PARAMS: Readonly<
  Record<string, { schema: z.ZodType; message: string }>
> = {
  [AB_FTUE_LADDER_PARAM]: {
    schema: ftueLadder,
    message:
      'needs 4 rising match counts 1-100 (Missions, Offers, Garage, Friends)',
  },
  [AB_FTU03_SCHEME_PARAM]: {
    schema: z.enum(AB_FTU03_SCHEMES),
    message: `needs one of ${AB_FTU03_SCHEMES.join(', ')}`,
  },
};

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

  const known = AB_CLIENT_PARAMS[path];
  if (known) {
    return known.schema.safeParse(value).success ? null : known.message;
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

/**
 * Randomisation units (A/B R14 "room-level for Car Grab, switchback for drop
 * time, user-level elsewhere"; Maulik §77):
 * - `user`: the Captain (account id);
 * - `room`: a Drift Club room-day (EX-017);
 * - `queue`: a mode queue × day switchback (EX-005, Ashish 2026-11-28): no
 *   hashing, the `queue_switchback` plan decides the arm of each queued
 *   mode per Riyadh day;
 * - `country_drop`: a country × drop switchback (EX-011): no hashing, the
 *   `switchback` block decides the arm.
 */
export const AB_UNITS = ['user', 'room', 'queue', 'country_drop'] as const;
export type AbUnit = (typeof AB_UNITS)[number];

/** EX-005 queue params: the MMR band and its widening, per queued mode. */
const QUEUE_MODE_PARAMS = ['drift_duel', 'elimination'].flatMap((m) =>
  ['mmr_band', 'mmr_band_widen', 'mmr_band_widen_every_s', 'mmr_band_cap'].map(
    (f) => `lobby.modes.${m}.${f}`,
  ),
);

/**
 * BF26 wave 1 hooks: the unit and the only params each experiment may set
 * (its hook reads nothing else, so any other param would do nothing).
 */
export const AB_HOOKS: Readonly<
  Record<string, { unit: AbUnit; params: readonly string[] }>
> = {
  'EX-001': { unit: 'user', params: [AB_FTUE_LADDER_PARAM] },
  'EX-002': { unit: 'user', params: [AB_FTU03_SCHEME_PARAM] },
  'EX-017': { unit: 'room', params: ['club_car_grab.grab_slot_frequency'] },
  'EX-005': { unit: 'queue', params: QUEUE_MODE_PARAMS },
  'EX-011': { unit: 'country_drop', params: [AB_DROP_HOUR_PARAM] },
};

/**
 * EX-011 switchback (A/B Specs: "EG and MA take opposite arms each drop,
 * swapping weekly", unit = country × drop, 2 + 2 per country over 4 drops).
 * `first` is the arm of `countries[0]` on `drops[0]`; which country starts
 * on which arm is not in the GDD, so the panel sets it.
 */
const switchbackSchema = z.strictObject({
  countries: z
    .array(z.string().regex(/^[A-Z]{2}$/))
    .length(2)
    .refine((c) => c[0] !== c[1], { message: 'two different countries' }),
  drops: z
    .array(z.string().regex(/^DROP-\d{2,3}$/, 'expected DROP-##'))
    .min(1)
    .max(12)
    .refine((d) => new Set(d).size === d.length, {
      message: 'drops repeat',
    }),
  first: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
});
export type AbSwitchback = z.infer<typeof switchbackSchema>;

/** The queued modes of an EX-005 switchback, in plan order. */
export const AB_QUEUE_MODES = ['drift_duel', 'elimination'] as const;
export type AbQueueMode = (typeof AB_QUEUE_MODES)[number];

/**
 * EX-005 switchback (Ashish 2026-11-28, Bilkesh OK: "one arm per mode
 * queue, switched daily"): Drift Duel and Elimination take opposite arms
 * each Riyadh day and swap the next day, from `start` for `days` days
 * (23–31 Jan 2027 = start 2027-01-23, 9 days). `first` is Drift Duel's arm
 * on day 1. A search keeps the arm of the day it started on.
 */
const queueSwitchbackSchema = z.strictObject({
  start: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
    .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), {
      message: 'not a date',
    }),
  days: z.number().int().min(1).max(31),
  first: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
});
export type AbQueueSwitchback = z.infer<typeof queueSwitchbackSchema>;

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
    /** Randomisation unit (A/B R14, `AB_UNITS`). */
    unit: z.enum(AB_UNITS),
    /** The country × drop plan; set only when `unit` is `country_drop`. */
    switchback: switchbackSchema.nullable().default(null),
    /** The mode × day plan; set only when `unit` is `queue` (EX-005). */
    queue_switchback: queueSwitchbackSchema.nullable().default(null),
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
    const hook = AB_HOOKS[exp.exp_id];
    if (hook && exp.unit !== hook.unit) {
      ctx.addIssue({
        code: 'custom',
        path: ['unit'],
        message: `${exp.exp_id} is randomised by ${hook.unit} (A/B Specs, Maulik §77)`,
      });
    }
    if (hook) {
      exp.variants.forEach((v, i) => {
        for (const p of Object.keys(v.params)) {
          if (!hook.params.includes(p)) {
            ctx.addIssue({
              code: 'custom',
              path: ['variants', i, 'params', p],
              message: `${exp.exp_id}'s hook reads only ${hook.params.join(', ')}`,
            });
          }
        }
      });
    }
    const sw = exp.switchback;
    if ((exp.unit === 'country_drop') !== (sw !== null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['switchback'],
        message: 'a country_drop test needs its switchback plan, and only it',
      });
    }
    const qs = exp.queue_switchback;
    if ((exp.unit === 'queue') !== (qs !== null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['queue_switchback'],
        message:
          'a queue test needs its mode × day switchback plan, and only it',
      });
    }
    for (const [plan, key] of [
      [sw, 'switchback'],
      [qs, 'queue_switchback'],
    ] as const) {
      if (!plan) continue;
      if (exp.variants.length !== 2) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants'],
          message: 'a switchback has exactly two arms',
        });
      }
      if (!exp.variants.some((v) => v.id === plan.first)) {
        ctx.addIssue({
          code: 'custom',
          path: [key, 'first'],
          message: `no variant "${plan.first}"`,
        });
      }
    }
    if (sw) {
      if (exp.geos) {
        ctx.addIssue({
          code: 'custom',
          path: ['geos'],
          message:
            'a switchback names its countries in the plan, not a geo fence',
        });
      }
    }
    if (exp.exp_id === 'EX-005') {
      const outside = (exp.geos ?? []).filter((g) => !AB_EX005_GEOS.has(g));
      if (outside.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['geos'],
          message: `EX-005 runs in EG and MA only (not ${outside.join(', ')})`,
        });
      }
      if (exp.state !== 'draft' && !exp.geos) {
        ctx.addIssue({
          code: 'custom',
          path: ['geos'],
          message: 'EX-005 needs its geo fence (EG, MA) before review',
        });
      }
    }
    if (exp.exp_id === 'EX-017') {
      const { min, max } = AB_GRAB_FREQUENCY_RANGE;
      exp.variants.forEach((v, i) => {
        const f = v.params['club_car_grab.grab_slot_frequency'];
        if (f === undefined) return;
        if (
          typeof f !== 'number' ||
          !Number.isInteger(f) ||
          f < min ||
          f > max
        ) {
          ctx.addIssue({
            code: 'custom',
            path: [
              'variants',
              i,
              'params',
              'club_car_grab.grab_slot_frequency',
            ],
            message: `EX-017 grab_slot_frequency is a whole number ${min}-${max}`,
          });
        }
      });
    }
    // A switchback covers its countries / mode queues whole: traffic does
    // not apply.
    if (!sw && !qs && exp.traffic_bp > AB_LAYER_MAX_TRAFFIC[exp.layer]) {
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

/**
 * BF34a NEW-7 (Ashish 2026-11-30 #16 / #17, Maulik §98): variant param
 * paths renamed since they were stored, old → new. EX-006's
 * `daily_reward.bonus_rc_shape` is `daily_calendar.daily_rc` (A/B Specs
 * canonical); migration `bf34aDailyCalendarRename` rewrites the live `ab`.
 */
export const AB_RENAMED_PARAMS: Readonly<Record<string, string>> = {
  'daily_reward.bonus_rc_shape': 'daily_calendar.daily_rc',
};

/** BF34a NEW-7: the registry name of EX-006 (Ashish #17, ADM-30 / 31). */
export const AB_EX006_NAME = 'Daily Reward RC split';

/**
 * A stored `ab` payload with the renamed param paths (`AB_RENAMED_PARAMS`),
 * so versions written before BF34a (drafts, retired versions read by
 * `registryAt` for a running Daily Reward week) still validate. Anything it
 * does not recognise is returned as is (the schema then decides).
 */
export function upgradeStoredAb(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const exps = (stored as { experiments?: unknown }).experiments;
  if (!Array.isArray(exps)) return stored;
  let changed = false;
  const experiments = exps.map((exp: unknown) => {
    const variants = (exp as { variants?: unknown } | null)?.variants;
    if (!Array.isArray(variants)) return exp;
    let expChanged = false;
    const next = variants.map((v: unknown) => {
      const params = (v as { params?: unknown } | null)?.params;
      if (!params || typeof params !== 'object' || Array.isArray(params)) {
        return v;
      }
      const keys = Object.keys(params);
      if (!keys.some((k) => k in AB_RENAMED_PARAMS)) return v;
      expChanged = true;
      const renamed: Record<string, unknown> = {};
      for (const k of keys) {
        const to = AB_RENAMED_PARAMS[k] ?? k;
        // A param already under the new path wins over the old one.
        if (to !== k && to in params) continue;
        renamed[to] = (params as Record<string, unknown>)[k];
      }
      return { ...(v as object), params: renamed };
    });
    if (!expChanged) return exp;
    changed = true;
    return { ...(exp as object), variants: next };
  });
  return changed ? { ...(stored as object), experiments } : stored;
}
