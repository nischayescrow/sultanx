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

/** Latest verdict per reviewer. */
function verdicts(
  spec: AbSpecLike,
): Map<string, { role: string; decision: string }> {
  const out = new Map<string, { role: string; decision: string }>();
  for (const a of spec.approvals) out.set(a.by.toString(), a);
  return out;
}

/**
 * Why `exp` cannot be approved yet (A/B Governance): Low needs 1 approval,
 * Medium 2 different approvers, High a LEAD (Bilkesh) or ADMIN approval; any
 * standing rejection blocks. Null when it may be approved.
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
  const ok = list.filter((v) => v.decision === 'approve');
  if (exp.risk_tier === 'low' && ok.length < 1) return 'Low needs 1 approval';
  if (exp.risk_tier === 'medium' && ok.length < 2) {
    return `Medium needs 2 approvers (${ok.length} so far)`;
  }
  if (
    exp.risk_tier === 'high' &&
    !ok.some((v) => v.role === 'LEAD' || v.role === 'ADMIN')
  ) {
    return 'High needs the Live Ops manager (LEAD) approval';
  }
  return null;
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
