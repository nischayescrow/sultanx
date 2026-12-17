import { isDeepStrictEqual } from 'node:util';
import type { AbRoleAction } from './keys/ab-roles.schema';
import {
  AB_DROPPED_EXPS,
  AB_PRICING_EXPS,
  type AbConfig,
  type AbExperiment,
  type AbState,
} from './keys/ab.schema';
import type { CalendarWindows } from './keys/calendar-windows.schema';

/** States a ramp action moves an experiment into (A/B Kill switch & ramp). */
const RAMP_STATES: ReadonlySet<AbState> = new Set([
  'running',
  'paused',
  'concluded',
  'rolled_out',
]);

/**
 * What an `ab` change does, as A/B role actions (M26, Maulik §65 M1). A new
 * experiment is `create`; → approved is `approve`; → running / paused /
 * concluded / rolled_out or a traffic change is `ramp`; anything else that
 * changes (spec fields, → review, a removal) is `edit`.
 */
export function abChangeActions(
  next: AbConfig,
  current: AbConfig,
): Set<AbRoleAction> {
  const actions = new Set<AbRoleAction>();
  const before = new Map(current.experiments.map((e) => [e.exp_id, e]));
  const after = new Set(next.experiments.map((e) => e.exp_id));
  for (const exp of next.experiments) {
    const old = before.get(exp.exp_id);
    if (!old) {
      actions.add('create');
      continue;
    }
    if (isDeepStrictEqual(exp, old)) continue;
    const { state, traffic_bp, ...rest } = exp;
    const { state: oldState, traffic_bp: oldTraffic, ...oldRest } = old;
    if (state !== oldState) {
      if (state === 'approved') actions.add('approve');
      else if (RAMP_STATES.has(state)) actions.add('ramp');
      else actions.add('edit');
    }
    if (traffic_bp !== oldTraffic) actions.add('ramp');
    if (!isDeepStrictEqual(rest, oldRest)) actions.add('edit');
  }
  if (current.experiments.some((e) => !after.has(e.exp_id))) {
    actions.add('edit');
  }
  return actions;
}

/** States a dropped test may still move to (back to draft, or stopped). */
const DROPPED_STOP_STATES: ReadonlySet<AbState> = new Set([
  'draft',
  'paused',
  'concluded',
]);

/**
 * BF77 (Maulik §142): why this change is refused for a dropped test
 * (`AB_DROPPED_EXPS`), or null. It cannot be added, and one that is already
 * stored cannot be sent to review, approved, started, resumed, shipped or
 * ramped up. Saving the registry with a stored one left as it is, stopping
 * it or removing it all pass, so an old row never blocks other tests.
 */
export function abDroppedIssue(
  next: AbConfig,
  current: AbConfig,
): string | null {
  const before = new Map(current.experiments.map((e) => [e.exp_id, e]));
  for (const exp of next.experiments) {
    if (!AB_DROPPED_EXPS.has(exp.exp_id)) continue;
    const old = before.get(exp.exp_id);
    if (
      !old ||
      exp.traffic_bp > old.traffic_bp ||
      (exp.state !== old.state && !DROPPED_STOP_STATES.has(exp.state))
    ) {
      return `${exp.exp_id} is dropped (A/B Testing Backlog): it cannot be created or started`;
    }
  }
  return null;
}

/** Economy (LY-02) and pricing tests (A/B Freeze windows "economy/pricing"). */
export function isEconomyOrPricing(exp: AbExperiment): boolean {
  return exp.layer === 'LY-02' || AB_PRICING_EXPS.has(exp.exp_id);
}

/**
 * Experiments this change starts, resumes or ramps up: running now and
 * either not running before or with more traffic than before.
 */
export function abStarts(next: AbConfig, current: AbConfig): AbExperiment[] {
  const before = new Map(current.experiments.map((e) => [e.exp_id, e]));
  return next.experiments.filter((e) => {
    if (e.state !== 'running') return false;
    const old = before.get(e.exp_id);
    return !old || old.state !== 'running' || e.traffic_bp > old.traffic_bp;
  });
}

export interface AbFreezeWindow {
  id: string;
  label: string;
  from: string;
  to: string;
  applies_to: 'med_high' | 'economy_pricing';
}

/**
 * Enforced A/B freeze windows from the shared calendar: `freeze_windows`
 * with a rule, plus the `ramadan` dates as an economy/pricing window.
 */
export function abFreezeWindows(cal: CalendarWindows): AbFreezeWindow[] {
  const list: AbFreezeWindow[] = cal.freeze_windows.flatMap((w) =>
    w.applies_to ? [{ ...w, applies_to: w.applies_to }] : [],
  );
  const ramadan = cal.ramadan;
  const listed =
    ramadan &&
    list.some(
      (w) =>
        w.applies_to === 'economy_pricing' &&
        w.from === ramadan.from &&
        w.to === ramadan.to,
    );
  if (cal.ramadan && !listed) {
    list.push({
      id: 'ramadan',
      label: 'Ramadan (shared calendar)',
      from: cal.ramadan.from,
      to: cal.ramadan.to,
      applies_to: 'economy_pricing',
    });
  }
  return list;
}

/** Whether `exp` may not start in `w` (null tier counts as not Low). */
export function frozenBy(exp: AbExperiment, w: AbFreezeWindow): boolean {
  return w.applies_to === 'med_high'
    ? exp.risk_tier !== 'low'
    : isEconomyOrPricing(exp);
}

/** Windows that contain the instant `at`. */
function openAt(windows: AbFreezeWindow[], at: Date): AbFreezeWindow[] {
  const t = at.getTime();
  return windows.filter((w) => Date.parse(w.from) <= t && t < Date.parse(w.to));
}

/**
 * The first freeze-window refusal for this change at `at`, or null
 * (A/B Freeze windows: "calendar-enforced"; M26 Maulik §65 M4).
 */
export function abFreezeIssue(
  next: AbConfig,
  current: AbConfig,
  cal: CalendarWindows,
  at: Date,
): string | null {
  const open = openAt(abFreezeWindows(cal), at);
  if (open.length === 0) return null;
  for (const exp of abStarts(next, current)) {
    const w = open.find((win) => frozenBy(exp, win));
    if (w) {
      const what =
        w.applies_to === 'med_high'
          ? `${exp.risk_tier ?? 'unset'}-tier`
          : 'economy/pricing';
      return `${exp.exp_id} cannot start or ramp up in ${w.label} (${w.from.slice(0, 10)} to ${w.to.slice(0, 10)} UTC): no ${what} tests`;
    }
  }
  return null;
}

/** Planned run [from, to) of an experiment, as ISO instants. */
export interface AbPlan {
  exp: AbExperiment;
  from: string | null;
  to: string | null;
}

/**
 * Freeze windows a planned run hits (collision check before review,
 * A/B Calendar & collisions). Planned dates come from the spec.
 * GDD A/B Freeze windows (BF19, Maulik §75.3):
 * - `med_high` (GCC launch month): only a Medium/High test that **starts**
 *   inside the window; a test that started earlier may run on.
 * - `economy_pricing` (Ramadan): **any overlap** ("no economy/pricing tests
 *   at all").
 */
export function planFreezeHits(
  plan: AbPlan,
  cal: CalendarWindows,
): AbFreezeWindow[] {
  if (!plan.from || !plan.to) return [];
  const a = Date.parse(plan.from);
  const b = Date.parse(plan.to);
  return abFreezeWindows(cal).filter((w) => {
    if (!frozenBy(plan.exp, w)) return false;
    const from = Date.parse(w.from);
    const to = Date.parse(w.to);
    return w.applies_to === 'med_high'
      ? from <= a && a < to
      : a < to && from < b;
  });
}
