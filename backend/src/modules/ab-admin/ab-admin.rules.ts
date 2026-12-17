import { planFreezeHits } from '../config/ab-governance';
import {
  AB_EXCLUSIVE_LAYERS,
  AB_LIVE_STATES,
  type AbConfig,
  type AbExperiment,
  type AbState,
} from '../config/keys/ab.schema';
import type { CalendarWindows } from '../config/keys/calendar-windows.schema';
import type { SeasonDef } from '../config/keys/season-calendar.schema';
import { riyadhSeasonBounds, riyadhSeasonIndex } from '../clock/clock.util';

/** The spec fields the rules read (Mongo row or a test fixture). */
export interface AbSpecLike {
  hypothesis: { if: string; then: string; because: string };
  primaryMetricId: string | null;
  decisionRule: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  approvals: Array<{
    by: { toString(): string };
    role: string;
    decision: 'approve' | 'reject';
    /** When the verdict was given (Mongo rows always have it). */
    at?: Date | null;
  }>;
}

/** The weekly drop switchback test (A/B Calendar: owns drop nights on LY-03). */
export const AB_DROP_SWITCHBACK_EXP = 'EX-011';

/** What a spec still lacks before review (Builder mandatory fields). */
export function specGaps(spec: AbSpecLike | null): string[] {
  if (!spec)
    return [
      'the spec (hypothesis, primary metric, decision rule, planned dates)',
    ];
  const gaps: string[] = [];
  const h = spec.hypothesis;
  if (!h.if.trim() || !h.then.trim() || !h.because.trim()) {
    gaps.push('hypothesis (if / then / because)');
  }
  if (!spec.primaryMetricId) gaps.push('primary metric');
  if (!spec.decisionRule.trim()) gaps.push('decision rule');
  if (!spec.plannedStart || !spec.plannedEnd)
    gaps.push('planned start and end');
  return gaps;
}

type Verdict = {
  by: string;
  role: string;
  decision: string;
  at: number | null;
};

/** Latest verdict per reviewer. */
function verdicts(spec: AbSpecLike): Map<string, Verdict> {
  const out = new Map<string, Verdict>();
  for (const a of spec.approvals) {
    const by = a.by.toString();
    out.set(by, {
      by,
      role: a.role,
      decision: a.decision,
      at: a.at ? new Date(a.at).getTime() : null,
    });
  }
  return out;
}

/**
 * BF34a #15 (GDD A/B Testing › Governance "Admin roles"): the roles that
 * fill each approval slot. GDD A/B Testing › Admin roles: "ADMIN can do
 * everything except LEAD approvals", so ADMIN fills the DESIGN slot only and
 * the LEAD slot is for LEAD alone (BF68 item 16; before, ADMIN filled both).
 * One reviewer still fills one slot only.
 */
const LEAD_SLOT: ReadonlySet<string> = new Set(['LEAD']);
const DESIGN_SLOT: ReadonlySet<string> = new Set(['DESIGN', 'ADMIN']);

/** Approvals each tier needs (Low 1, Medium Lead + Design, High Design → Lead). */
export const AB_APPROVALS_NEEDED = { low: 1, medium: 2, high: 2 } as const;

/** Standing approvals from reviewers whose role counts (LEAD, DESIGN; ADMIN counts as DESIGN). */
function counted(spec: AbSpecLike | null): Verdict[] {
  if (!spec) return [];
  return [...verdicts(spec).values()].filter(
    (v) =>
      v.decision === 'approve' &&
      (LEAD_SLOT.has(v.role) || DESIGN_SLOT.has(v.role)),
  );
}

/** A Design-slot and a Lead-slot approval from two people (Lead after Design if `ordered`). */
function pairOf(ok: Verdict[], ordered: boolean): boolean {
  return ok.some(
    (d) =>
      DESIGN_SLOT.has(d.role) &&
      ok.some(
        (l) =>
          l.by !== d.by &&
          LEAD_SLOT.has(l.role) &&
          (!ordered || d.at === null || l.at === null || l.at >= d.at),
      ),
  );
}

/**
 * Why `exp` cannot be approved yet (BF34a #15, GDD A/B Governance "Admin
 * roles"): Low needs 1 approval from LEAD or DESIGN (ADMIN counts as
 * DESIGN); Medium needs LEAD + DESIGN (two people); High needs the DESIGN
 * review first, then the LEAD (Bilkesh) approval. ADMIN fills the DESIGN slot
 * only, so Medium and High need a real LEAD (BF68 item 16). Any standing
 * rejection blocks. Null when it may be approved.
 */
export function approvalGap(
  exp: AbExperiment,
  spec: AbSpecLike | null,
): string | null {
  if (!exp.risk_tier) return 'set the risk tier first';
  const list = spec ? [...verdicts(spec).values()] : [];
  if (list.some((v) => v.decision === 'reject')) {
    return 'a reviewer rejected it; the rejection must be replaced first';
  }
  const ok = counted(spec);
  const lead = ok.some((v) => LEAD_SLOT.has(v.role));
  const design = ok.some((v) => DESIGN_SLOT.has(v.role));
  if (exp.risk_tier === 'low') {
    return ok.length >= 1 ? null : 'Low needs 1 approval (Lead or Design)';
  }
  if (exp.risk_tier === 'medium') {
    if (pairOf(ok, false)) return null;
    if (!lead && !design) return 'Medium needs Lead + Design approvals';
    if (!design) return 'Medium needs the Design approval too';
    if (!lead) return 'Medium needs the Lead approval too';
    return 'Medium needs Lead + Design from two different people';
  }
  if (pairOf(ok, true)) return null;
  if (!design) return 'High needs the Design review first';
  if (pairOf(ok, false)) {
    return 'High needs the Live Ops manager (LEAD) approval after the Design review: the LEAD approval came first, so LEAD approves again';
  }
  return 'High needs the Live Ops manager (LEAD) approval after the Design review';
}

/** Approvals so far and needed for the tier (ADM-31 "N of M"). */
export function approvalProgress(
  exp: AbExperiment,
  spec: AbSpecLike | null,
): { count: number; needed: number | null } {
  return {
    count: Math.min(
      counted(spec).length,
      exp.risk_tier ? AB_APPROVALS_NEEDED[exp.risk_tier] : Infinity,
    ),
    needed: exp.risk_tier ? AB_APPROVALS_NEEDED[exp.risk_tier] : null,
  };
}

export type CollisionKind = 'layer' | 'drop_calendar' | 'season' | 'freeze';
export interface Collision {
  kind: CollisionKind;
  /** `block` stops review; `warn` goes on the report. */
  severity: 'block' | 'warn';
  message: string;
}

const overlaps = (a0: number, a1: number, b0: number, b1: number) =>
  a0 < b1 && b0 < a1;

/**
 * Collision check for one experiment's planned run (A/B Calendar &
 * collisions: layer occupancy, drop calendar, season boundaries, freeze
 * windows). Freeze hits block review; the rest are reported.
 */
export function collisions(
  exp: AbExperiment,
  spec: AbSpecLike | null,
  ab: AbConfig,
  plans: ReadonlyMap<string, { start: Date | null; end: Date | null }>,
  cal: CalendarWindows,
  seasons: readonly SeasonDef[],
): Collision[] {
  const out: Collision[] = [];
  const start = spec?.plannedStart ?? null;
  const end = spec?.plannedEnd ?? null;
  if (!start || !end) {
    return [
      {
        kind: 'freeze',
        severity: 'block',
        message:
          'no planned dates yet: the calendar check needs a start and an end',
      },
    ];
  }
  const a0 = start.getTime();
  const a1 = end.getTime();

  for (const other of ab.experiments) {
    if (other.exp_id === exp.exp_id || other.layer !== exp.layer) continue;
    const p = plans.get(other.exp_id);
    const live = AB_LIVE_STATES.has(other.state);
    const planned =
      p?.start &&
      p?.end &&
      overlaps(a0, a1, p.start.getTime(), p.end.getTime());
    if (!live && !planned) continue;
    if (other.exp_id === AB_DROP_SWITCHBACK_EXP) continue;
    out.push({
      kind: 'layer',
      severity: 'warn',
      message: AB_EXCLUSIVE_LAYERS.has(exp.layer)
        ? `${exp.layer} runs one test at a time: ${other.exp_id} is ${live ? 'live' : 'planned'} in the same window`
        : `${other.exp_id} is ${live ? 'live' : 'planned'} on ${exp.layer} in the same window`,
    });
  }

  const drop = plans.get(AB_DROP_SWITCHBACK_EXP);
  if (
    exp.layer === 'LY-03' &&
    exp.exp_id !== AB_DROP_SWITCHBACK_EXP &&
    drop?.start &&
    drop?.end &&
    overlaps(a0, a1, drop.start.getTime(), drop.end.getTime())
  ) {
    out.push({
      kind: 'drop_calendar',
      severity: 'warn',
      message: `${AB_DROP_SWITCHBACK_EXP} switchback owns drop nights in this window: flagged for interference review`,
    });
  }

  const first = riyadhSeasonIndex(start, seasons);
  const last = riyadhSeasonIndex(new Date(a1 - 1), seasons);
  if (first !== last) {
    const at =
      first === 0
        ? riyadhSeasonBounds(1, seasons).start
        : riyadhSeasonBounds(first, seasons).end;
    out.push({
      kind: 'season',
      severity: 'warn',
      message: `the planned run crosses the season reset at ${at.toISOString()}`,
    });
  }

  for (const w of planFreezeHits(
    { exp, from: start.toISOString(), to: end.toISOString() },
    cal,
  )) {
    out.push({
      kind: 'freeze',
      severity: 'block',
      message:
        w.applies_to === 'med_high'
          ? `the planned start falls in ${w.label} (${w.from.slice(0, 10)} to ${w.to.slice(0, 10)} UTC)`
          : `${w.label} (${w.from.slice(0, 10)} to ${w.to.slice(0, 10)} UTC) overlaps the planned run`,
    });
  }
  return out;
}

/** States that mean the test ran and needs a decision-log row first. */
export const AB_DECIDED_STATES: ReadonlySet<AbState> = new Set([
  'concluded',
  'rolled_out',
]);

/**
 * BF34a #15 Rollout Control (A/B Testing › Admin "Rollout Control" and
 * Governance): ship the winner by tier. High 1 → 10 → 50 → 100 %, Medium
 * 10 → 50 → 100 %, Low direct to 100 %; 24 h soak per step on High and
 * Medium ("High tier: 24h soak per step"; Medium "Ramp 10->50->100, 24h
 * soak").
 */
export const AB_SHIP_RAMP = {
  high: [1, 10, 50, 100],
  medium: [10, 50, 100],
  low: [100],
} as const;
export const AB_SHIP_SOAK_MS = {
  high: 24 * 3_600_000,
  medium: 24 * 3_600_000,
  low: 0,
} as const;

/**
 * Tests whose shipped arm graduates into live-ops config automatically at
 * 100 % (as a config draft that goes live through the normal config flow).
 * EX-017 Car Grab cadence: the winner's `grab_slot_frequency` becomes the
 * Lobby Config `club_car_grab` value (Maulik §97 #15 "car_grab_slot").
 */
export const AB_GRADUATION_PARAMS: Readonly<
  Record<string, { key: 'club_car_grab'; field: 'grab_slot_frequency' }>
> = {
  'EX-017': { key: 'club_car_grab', field: 'grab_slot_frequency' },
};

export type AbRampTier = keyof typeof AB_SHIP_RAMP;

/** The next ship % after `pct` (null = already at 100 %). */
export function nextShipPct(tier: AbRampTier, pct: number | null): number {
  const steps: readonly number[] = AB_SHIP_RAMP[tier];
  if (pct === null) return steps[0];
  const next = steps.find((s) => s > pct);
  return next ?? 100;
}

/** When the current step's soak ends (null = no soak for the tier). */
export function soakEndsAt(tier: AbRampTier, stepAt: Date): Date | null {
  const ms = AB_SHIP_SOAK_MS[tier];
  return ms > 0 ? new Date(stepAt.getTime() + ms) : null;
}
