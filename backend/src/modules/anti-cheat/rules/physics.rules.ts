import { speedDkmh } from '@/modules/scoring/quantize';
import { SampleFlag, TICK_HZ, TICK_MS } from '@/modules/scoring/scoring.types';
import type { AntiCheatThresholds } from './thresholds';
import { Finding, RuleId, SlotData, Verdict } from './types';

const HIT = SampleFlag.HIT_STATIC | SampleFlag.HIT_CAR;

export interface PhysicsResult {
  findings: Finding[];
  /** Copy of `fl` with implied collisions set (HIT_STATIC). */
  fl: number[];
  impliedCollisionTicks: number[];
  /** BF49 (TC-557): ticks pinned on a wall (HIT_STATIC set, no finding). */
  wedgeTicks: number[];
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/**
 * Per-slot physics bounds (P1 plan §2.5): top speed, acceleration, an
 * unflagged hard deceleration (implied collision: breaks the drift and holds),
 * and position vs velocity (teleport / speed hack). Speeds are recomputed
 * from velocity; the client's `spd` is never trusted. Pairs that span a
 * telemetry gap or a respawn are skipped; contacts excuse acceleration.
 * BF49 (QA TC-557): a car pinned on a wall (speed reported, almost no
 * movement) is a collision on that tick: the drift breaks, no finding.
 */
export function physicsRules(
  data: SlotData,
  th: AntiCheatThresholds,
  carModel = 'default',
): PhysicsResult {
  const s = data.timeline.samples;
  const n = s.fl.length;
  const fl = [...s.fl];
  const maxDkmh =
    (th.max_speed_kmh_by_model[carModel] ?? th.max_speed_kmh_by_model.default) *
    10;
  const implied: number[] = [];
  const wedged: number[] = [];
  let overSpeedTick = -1;
  let peak = 0;
  let accelTick = -1;
  let checked = 0;
  let posBreaches = 0;
  const active = (i: number) => !(s.fl[i] & SampleFlag.INACTIVE);
  const speedCm = (i: number) => Math.hypot(s.vx[i], s.vz[i]);

  for (let i = 0; i < n; i++) {
    if (!active(i)) continue;
    const tick = data.timeline.tick_start + i;
    const dkmh = speedDkmh(s.vx[i], s.vz[i]);
    if (dkmh > maxDkmh) {
      if (overSpeedTick < 0) overSpeedTick = tick;
      peak = Math.max(peak, dkmh);
    }
    if (i === 0 || !active(i - 1) || s.fl[i] & SampleFlag.RESPAWN) continue;

    // m/s² from the change in horizontal speed over one tick.
    const accel = ((speedCm(i) - speedCm(i - 1)) * TICK_HZ) / 100;
    const contact = (s.fl[i] | s.fl[i - 1]) & HIT;
    if (!contact && accel > th.max_accel_ms2 && accelTick < 0) accelTick = tick;
    if (!contact && -accel > th.implied_collision_decel_ms2) {
      fl[i] |= SampleFlag.HIT_STATIC;
      implied.push(tick);
    }

    // Δpos against v·dt (end-of-tick velocity, cm).
    const ex = s.vx[i] / TICK_HZ;
    const ey = s.vy[i] / TICK_HZ;
    const ez = s.vz[i] / TICK_HZ;
    const err = Math.hypot(
      s.px[i] - s.px[i - 1] - ex,
      s.py[i] - s.py[i - 1] - ey,
      s.pz[i] - s.pz[i - 1] - ez,
    );
    const tol = Math.max(
      th.pos_vel_tolerance.ratio * Math.hypot(ex, ey, ez),
      th.pos_vel_tolerance.min_cm,
    );
    // BF49 (TC-557): pinned on a wall: the car reports drift speed but its
    // horizontal position barely moves (scraping along a wall is flagged by
    // the client's contact watch; this covers the pinned car on any build).
    // The tick is a collision (it pays nothing), not a position breach.
    const moved = Math.hypot(s.px[i] - s.px[i - 1], s.pz[i] - s.pz[i - 1]);
    if (
      !(fl[i] & HIT) &&
      dkmh >= th.wedge.min_dkmh &&
      moved < th.wedge.max_move_ratio * Math.hypot(ex, ez)
    ) {
      fl[i] |= SampleFlag.HIT_STATIC;
      wedged.push(tick);
      continue;
    }
    checked++;
    if (err > tol) posBreaches++;
  }

  const findings: Finding[] = [];
  if (overSpeedTick >= 0) {
    findings.push({
      rule: RuleId.MAX_SPEED,
      verdict: Verdict.VOID,
      detail: `${peak / 10} km/h > ${maxDkmh / 10} (${carModel}) from tick ${overSpeedTick}`,
    });
  }
  if (accelTick >= 0) {
    findings.push({
      rule: RuleId.MAX_ACCEL,
      verdict: Verdict.VOID,
      detail: `acceleration > ${th.max_accel_ms2} m/s² at tick ${accelTick}`,
    });
  }
  if (implied.length > 0) {
    findings.push({
      rule: RuleId.IMPLIED_COLLISION,
      verdict: Verdict.HOLD,
      detail: `${implied.length} unflagged deceleration(s) > ${th.implied_collision_decel_ms2} m/s², first at tick ${implied[0]}`,
    });
  }
  const ratio = checked > 0 ? posBreaches / checked : 0;
  if (ratio > th.pos_vel_tolerance.max_breach_ratio) {
    findings.push({
      rule: RuleId.POS_VEL,
      verdict: Verdict.VOID,
      detail: `position off velocity on ${pct(ratio)} of ticks`,
    });
  }
  return { findings, fl, impliedCollisionTicks: implied, wedgeTicks: wedged };
}

/**
 * Time dilation (§2.5): no accepted batch may end later than the server's
 * elapsed match time × 20 + slack at the moment it arrived.
 */
export function timeDilationRule(
  data: SlotData,
  startedAt: Date | null,
  th: AntiCheatThresholds,
): Finding[] {
  if (!startedAt) return [];
  for (const b of data.batches) {
    const allowed =
      Math.floor((b.receivedAt.getTime() - startedAt.getTime()) / TICK_MS) +
      th.time_dilation_slack_ticks;
    if (b.tickStart + b.tickCount > allowed) {
      return [
        {
          rule: RuleId.TIME_DILATION,
          verdict: Verdict.VOID,
          detail: `batch ending at tick ${b.tickStart + b.tickCount} arrived when ${allowed} was the limit`,
        },
      ];
    }
  }
  return [];
}

/** Ingest flags (T14) → verdicts. Clock tampering voids; integrity problems hold. */
const INGEST_VERDICT: Readonly<Record<string, Verdict>> = {
  time_dilation: Verdict.VOID,
  ticks_out_of_range: Verdict.VOID,
  bad_signature: Verdict.HOLD,
  chain_broken: Verdict.HOLD,
  seq_conflict: Verdict.HOLD,
  tick_discontinuity: Verdict.REVIEW,
};

export function ingestRule(flags: string[]): Finding[] {
  const counts = new Map<string, number>();
  for (const f of flags) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts].map(([reason, count]) => ({
    rule: RuleId.INGEST,
    verdict: INGEST_VERDICT[reason] ?? Verdict.REVIEW,
    detail: `${reason} ×${count}`,
  }));
}
