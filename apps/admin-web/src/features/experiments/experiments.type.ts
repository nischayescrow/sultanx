/** Payload of DriftGame's `ab` config key (experiment registry, P1 T37). DriftGame validates every write. */

export const AB_BUCKETS = 10_000;
export const AB_KEY = "ab";

export const AB_LAYERS = ["LY-01", "LY-02", "LY-03", "LY-04", "LY-05", "LY-06"] as const;
export type AbLayer = (typeof AB_LAYERS)[number];

export const AB_STATES = ["draft", "review", "approved", "running", "paused", "concluded", "rolled_out"] as const;
export type AbState = (typeof AB_STATES)[number];

export const AB_RISK_TIERS = ["low", "medium", "high"] as const;
export type AbRiskTier = (typeof AB_RISK_TIERS)[number];

export type AbVariant = {
  id: string;
  control: boolean;
  weight_bp: number;
  params: Record<string, unknown>;
};

/** Randomisation unit (A/B R14; BF26 adds queue and the EX-011 country × drop switchback). */
export type AbUnit = "user" | "room" | "queue" | "country_drop";

/** EX-011 switchback plan: countries[i] on drops[k] runs arm (first + i + k) mod 2. */
export type AbSwitchback = { countries: string[]; drops: string[]; first: string };

/**
 * EX-005 switchback plan (Ashish 2026-11-28): one arm per mode queue, switched daily. Drift Duel runs `first` on
 * day 1 (`start`, a Riyadh day), Elimination the other arm; they swap every day for `days` days.
 */
export type AbQueueSwitchback = { start: string; days: number; first: string };

/** EX-005 queue params: the MMR band and its widening, per queued mode (DriftGame `QUEUE_MODE_PARAMS`). */
const QUEUE_MODE_PARAMS = ["drift_duel", "elimination"].flatMap((m) =>
  ["mmr_band", "mmr_band_widen", "mmr_band_widen_every_s", "mmr_band_cap"].map((f) => `lobby.modes.${m}.${f}`),
);

/**
 * BF26 wave 1 hooks (DriftGame `AB_HOOKS`): the unit and the only params each test may set; the hook reads
 * nothing else, so the game refuses any other param or unit.
 */
export const AB_HOOK_RULES: Readonly<Record<string, { unit: AbUnit; params: readonly string[] }>> = {
  "EX-001": { unit: "user", params: ["client.ftue_ladder"] },
  "EX-002": { unit: "user", params: ["client.ftu03_default_scheme"] },
  "EX-017": { unit: "room", params: ["club_car_grab.grab_slot_frequency"] },
  "EX-005": { unit: "queue", params: QUEUE_MODE_PARAMS },
  "EX-011": { unit: "country_drop", params: ["store.drop_hour_gst"] },
};

/**
 * BF16 server hooks (DriftGame `AB_HOOK_PARAMS` / `AB_HOOK_LAYERS`): user-unit tests whose non-control arms set
 * this one param only (required from review on). No other test may set it.
 */
export const AB_BF16_HOOKS: Readonly<Record<string, { layer: AbLayer; param: string }>> = {
  // EX-006 "Daily Reward RC split" (Maulik §114 #2): the Day 1 / Day 4 RC, e.g. { day1: 175, day4: 175 }.
  "EX-006": { layer: "LY-02", param: "daily_calendar.daily_rc" },
  "EX-007": { layer: "LY-02", param: "economy.mission_rc_table.daily" },
  "EX-013": { layer: "LY-03", param: "subscriptions.falcon_product" },
};

/** BF26 EX-017 (Maulik §90): `grab_slot_frequency` is a whole number 3–5. */
export const AB_GRAB_FREQUENCY_RANGE = { min: 3, max: 5 } as const;

export type AbExperiment = {
  exp_id: string;
  name: string;
  layer: AbLayer;
  unit: AbUnit;
  /** Geo fence (ISO alpha-2), null = every geo. BF16: EX-013 runs in EG + MA only. */
  geos?: string[] | null;
  /** BF26 EX-011: the country × drop plan; only on a `country_drop` test. */
  switchback?: AbSwitchback | null;
  /** BF26 EX-005: the mode × day plan; only on a `queue` test. */
  queue_switchback?: AbQueueSwitchback | null;
  state: AbState;
  risk_tier: AbRiskTier | null;
  traffic_bp: number;
  variants: AbVariant[];
};

export type AbConfig = { experiments: AbExperiment[] };

/** Max traffic per test in buckets (Layers sheet). */
export const AB_LAYER_MAX: Record<AbLayer, number> = {
  "LY-01": 10_000,
  "LY-02": 4_000,
  "LY-03": 5_000,
  "LY-04": 8_000,
  "LY-05": 10_000,
  "LY-06": 5_000,
};

/** Layers that hold one running or paused test at a time. */
export const AB_EXCLUSIVE: ReadonlySet<AbLayer> = new Set<AbLayer>(["LY-01", "LY-02", "LY-06"]);

export const AB_LIVE: ReadonlySet<AbState> = new Set<AbState>(["running", "paused"]);

/** Notifications EX-031…035 and EX-038 are listed only and never run (AB Testing #19). */
export const AB_LISTED_ONLY: ReadonlySet<string> = new Set([
  "EX-031",
  "EX-032",
  "EX-033",
  "EX-034",
  "EX-035",
  "EX-038",
]);

/** Layer rows of the board (ADM-32); `max` and `rule` are the GDD Layers sheet wording. */
export const LAYER_INFO: { id: AbLayer | "GH"; name: string; max: string; rule: string }[] = [
  { id: "LY-01", name: "Onboarding / FTUE", max: "95% of new installs", rule: "One FTUE test at a time" },
  {
    id: "LY-02",
    name: "Economy and progression · server",
    max: "Up to 40% per test",
    rule: "Max one faucet-touching test",
  },
  {
    id: "LY-03",
    name: "Store, offers and pricing · server",
    max: "≤ 50% · pricing ≤ 40%",
    rule: "Pricing exclusive; EX-011 blocks the drop calendar",
  },
  { id: "LY-04", name: "UI/UX and copy", max: "≤ 80%", rule: "Parallel if different screens" },
  { id: "LY-05", name: "Notifications", max: "Per test", rule: "Notification framework rules" },
  {
    id: "LY-06",
    name: "Matchmaking and rooms · server",
    max: "≤ 50% of rooms / queues",
    rule: "One at a time game-wide",
  },
  { id: "GH", name: "Global long-term holdout", max: "5% of all players", rule: "Excluded from every layer" },
];

/** GDD Guardrails and Auto-Stop sheet, as drawn on the ADM-34 board. */
export const AUTOSTOP_RULES: { metric: string; threshold: string; check: string; action: string; owner: string }[] = [
  {
    metric: "Sample ratio (SRM)",
    threshold: "chi-sq p < 0.001",
    check: "Daily · hourly first 48 h",
    action: "Auto-pause + invalidate",
    owner: "Data",
  },
  {
    metric: "Crash-free sessions",
    threshold: "< 99.3% or −0.3 pt vs control",
    check: "Hourly",
    action: "Auto-stop",
    owner: "Engineering",
  },
  {
    metric: "Quit / disconnect",
    threshold: "> +2 pt vs control",
    check: "Hourly",
    action: "Auto-pause",
    owner: "Design",
  },
  {
    metric: "RC faucet",
    threshold: "Variant > model +25%",
    check: "Daily",
    action: "Auto-pause",
    owner: "Economy owner",
  },
  {
    metric: "D1 retention",
    threshold: "−3 pt at the 50% checkpoint",
    check: "Checkpoints",
    action: "Alert · review in 24 h",
    owner: "Product",
  },
  {
    metric: "Revenue per exposed",
    threshold: "−10% alert · −20% pause",
    check: "Checkpoints",
    action: "Alert / pause",
    owner: "Monetization",
  },
  {
    metric: "Notification opt-out",
    threshold: "> 0.5% campaign contribution",
    check: "Daily",
    action: "Pause variant",
    owner: "LiveOps",
  },
  {
    metric: "Uninstall within 24 h of push",
    threshold: "> 0.1%",
    check: "Daily",
    action: "Auto-pause",
    owner: "LiveOps",
  },
  {
    metric: "Exposure volume",
    threshold: "< 50% of expected for 2 days",
    check: "Daily",
    action: "Alert",
    owner: "Data",
  },
  {
    metric: "Support tickets",
    threshold: "> 2× baseline on the tested surface",
    check: "Daily",
    action: "Alert · review",
    owner: "Support + Product",
  },
];

/** Display only; the real approval rules are enforced by the backend (BF34a #15). GDD A/B Testing, Governance sheet. */
export const TIER_RULES_PREFIX = "Drafts: Live Ops, Design. Approvers by risk tier:";
export const TIER_RULES_SUFFIX = "Every approval asks for your password.";
export const TIER_RULES: { tier: AbRiskTier; text: string }[] = [
  { tier: "low", text: "Low · 1 (Lead or Design)" },
  { tier: "medium", text: "Medium · Lead + Design" },
  { tier: "high", text: "High · Design reviews, Bilkesh (Lead) approves" },
];

/** Minimum runtime per risk tier (GDD Governance: Low 10 d, Medium 14 d, High 14 d, pricing 28 d). */
export const TIER_RUNTIME_MIN: Record<AbRiskTier, string> = {
  low: "10 days minimum (or 2 full weekly cycles)",
  medium: "14 days minimum",
  high: "14 days minimum; pricing tests 28 days (billing cycle)",
};
export const COLLISION_CLEAR_TEXT = "No conflict: layers, drop calendar, season boundary and freeze windows are clear.";

/** `GET /admin/game-config/ab-exposures` */
export type AbExposureVariant = {
  id: string;
  control: boolean;
  weight_bp: number;
  exposed: number;
  daily: number[];
};
export type AbExposureRow = {
  exp_id: string;
  variants: AbExposureVariant[];
  holdout: number;
  total: number;
  srm: { chi_sq: number; df: number; p: number; fail: boolean } | null;
  /** EX-013 only (BF16, Maulik §84): store-country mismatches at purchase. */
  country_check?: { buyers: number; mismatched: number; pct: number; alert: boolean };
};
export type AbExposures = { experiments: AbExposureRow[]; days: string[] };

export type CollisionIssue = { level: "error" | "warning"; text: string };

/**
 * GDD A/B Testing › Calendar sheet (A8; GDD 2026-11-26, BF19): planned tests and the freeze windows,
 * Jan – Mar 2027. Soft launch (EG + MA) 1 Jan, global launch 1 Feb; soft-launch tests run on days 1–29.
 * Maulik §77 (Ashish): EX-005 ends 31 Jan; EX-011 = 4 drops (7, 14, 21, 28 Jan); Drop 01 goes live 1 Jan
 * at soft launch and weekly drops start Thu 7 Jan (Store Design #21). `marks` = drop nights (Riyadh days).
 */
/** Thursdays from Thu 7 Jan 2027 through the calendar span (weekly store drops, Store Design #21). */
const WEEKLY_DROPS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2027, 0, 7 + 7 * i)).toISOString().slice(0, 10),
);

export const AB_CALENDAR: {
  row: string;
  from: string;
  to: string;
  text: string;
  freeze?: boolean;
  marks?: string[];
}[] = [
  {
    row: "Store · drops",
    from: "2027-01-01",
    to: "2027-03-31",
    text: "Drop 01 · 1 Jan; weekly Thu from 7 Jan",
    marks: ["2027-01-01", ...WEEKLY_DROPS],
  },
  { row: "LY-01 · EX-002", from: "2027-01-01", to: "2027-01-10", text: "1–10 Jan" },
  { row: "LY-01 · EX-001", from: "2027-01-11", to: "2027-01-26", text: "11–26 Jan" },
  { row: "LY-02 · EX-006", from: "2027-01-02", to: "2027-01-15", text: "2–15 Jan" },
  { row: "LY-02 · EX-007", from: "2027-01-16", to: "2027-01-29", text: "16–29 Jan" },
  { row: "LY-03 · EX-013", from: "2027-01-01", to: "2027-01-29", text: "1–29 Jan · EG + MA only" },
  { row: "LY-03 · EX-010", from: "2027-03-11", to: "2027-03-31", text: "11–31 Mar" },
  {
    row: "LY-03 · EX-011",
    from: "2027-01-04",
    to: "2027-01-29",
    text: "Switchback · 4 drops: 7, 14, 21, 28 Jan",
    marks: ["2027-01-07", "2027-01-14", "2027-01-21", "2027-01-28"],
  },
  { row: "LY-06 · EX-017", from: "2027-01-08", to: "2027-01-22", text: "8–22 Jan" },
  { row: "LY-06 · EX-005", from: "2027-01-23", to: "2027-01-31", text: "23–31 Jan · daily switchback Duel / Elimination" },
  { row: "LY-05 · EX-031..", from: "2027-01-01", to: "2027-03-31", text: "Notification suite · rolling" },
  { row: "Freeze · GCC launch", from: "2027-02-01", to: "2027-02-28", text: "No Medium/High starts", freeze: true },
  { row: "Freeze · Ramadan", from: "2027-02-08", to: "2027-03-10", text: "No economy or pricing", freeze: true },
];
export const AB_CALENDAR_SPAN = { from: "2027-01-01", to: "2027-03-31" };

/** Approvers by person per tier (A1, GDD Governance sheet); who signed is stored later (Maulik M1 / M2). */
export const TIER_APPROVERS: Record<AbRiskTier, { who: string; does: "review" | "approves" }[]> = {
  low: [{ who: "Lead or Design", does: "approves" }],
  medium: [
    { who: "Lead", does: "approves" },
    { who: "Design", does: "approves" },
  ],
  high: [
    { who: "Design", does: "review" },
    { who: "Bilkesh (Lead)", does: "approves" },
  ],
};

/** GDD Compliance sheet, the review-time ethics checklist for pricing tests. */
export const ETHICS_CHECKLIST = [
  "Uniform random, no propensity targeting",
  "Test buyers honoured at the better price",
  "Real store SKU pairs",
];

/**
 * A13 system picker: the GDD Backlog's systems with the risk tier the GDD
 * rules suggest (Rules #7–9: High = economy values, pricing, matchmaking;
 * Medium = FTUE, merchandising, BP pacing, Car Grab cadence; Low = UI, copy,
 * notifications). A suggestion only; live ops sets the tier.
 */
export const AB_SYSTEMS: { name: string; tier: AbRiskTier }[] = [
  { name: "Economy", tier: "high" },
  { name: "Economy/Store", tier: "high" },
  { name: "IAP/Pricing", tier: "high" },
  { name: "Store/Offers", tier: "high" },
  { name: "Difficulty/Balance", tier: "high" },
  { name: "Onboarding", tier: "medium" },
  { name: "Store", tier: "medium" },
  { name: "IAP/Offers", tier: "medium" },
  { name: "Progression", tier: "medium" },
  { name: "Social/LiveOps", tier: "medium" },
  { name: "Store/LiveOps", tier: "low" },
  { name: "Store/UX", tier: "low" },
  { name: "Social", tier: "low" },
  { name: "LiveOps", tier: "low" },
  { name: "UI/UX", tier: "low" },
  { name: "Notifications", tier: "low" },
];

/** ADM-31 queue columns (BF34a #15): "N of M" and "Submitted · user · date". */
export const REVIEW_COPY = {
  approvals: "Approvals",
  submitted: "Submitted",
  approvalsOf: (count: number, needed: number | null) => `${count} of ${needed ?? "?"}`,
} as const;

/** Ship ramp per tier (A13, Admin Panel › Rollout Control; game `AB_SHIP_RAMP`). */
export const SHIP_STEPS: Record<AbRiskTier, number[]> = {
  high: [1, 10, 50, 100],
  medium: [10, 50, 100],
  low: [100],
};

/** Soak per ship step (24 h with guardrail watch; Low goes straight to 100 %). */
export const SHIP_SOAK_H: Record<AbRiskTier, number> = { high: 24, medium: 24, low: 0 };

/** ADM-36 Rollout Control copy (BF34a #15). */
export const ROLLOUT_COPY = {
  shipTitle: (expId: string, name: string) => `Ship · ${expId} ${name}`,
  ramp: "Ramp",
  noShip: 'No concluded experiment has a "ship" decision in the Decision Log.',
  pick: "Experiment",
  winner: "Shipped variant",
  promote: "Promote",
  halt: "Halt",
  resume: "Resume",
  comment: "Comment",
  stepDone: "Done",
  stepCurrent: "Current",
  stepHalted: "Halted",
  stepNext: "Next",
  notStarted: "Not started",
  status: { ramping: "Ramping", halted: "Halted", graduated: "At 100%" } as Record<string, string>,
  soakUntil: (when: string) => `Soak until ${when}`,
  graduated: (key: string, version: number, param: string, value: unknown) =>
    `Graduated into live-ops config: ${param} = ${JSON.stringify(value)} as ${key} draft v${version}. It goes live through the normal config flow (approval, audit).`,
  graduatedManual: "At 100%. This test has no automatic graduation: set the value in live-ops config.",
  history: "Steps",
  confirm: {
    promote: "The winner moves to the next ship step for every Captain in scope.",
    halt: "The rollout stops at its current step until it is resumed.",
    resume: "The rollout continues; the step's 24-hour soak starts again.",
  } as Record<"promote" | "halt" | "resume", string>,
  done: (action: string, expId: string) => `${action} recorded for ${expId}`,
  rampRole: "Ramping needs the ramp role (ab_roles).",
} as const;
