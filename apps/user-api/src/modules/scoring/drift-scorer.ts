import { slipDdeg, speedDkmh } from './quantize';
import {
  DriftBreak,
  DriftRecord,
  IntBand,
  SAMPLE_KEYS,
  SampleFlag,
  Samples,
  ScoreResult,
  ScoringConstants,
  ScoringWindow,
  TICK_HZ,
  TICK_MS,
  Timeline,
} from './scoring.types';

/** A tick counts as "active" (not idle) at ≥ 5 km/h or with throttle input. */
export const ACTIVE_MIN_DKMH = 50;

const COLLISION_BITS = SampleFlag.HIT_STATIC | SampleFlag.HIT_CAR;

function bandValue(bands: IntBand[], x: number): number {
  for (const band of bands) {
    if (x >= band.lo && (band.hi === null || x <= band.hi)) return band.value;
  }
  return 0;
}

/** Throws when constants cannot produce integer quarter-points per tick. */
export function assertScoringConstants(c: ScoringConstants): void {
  if (c.tick_hz !== TICK_HZ) {
    throw new Error(`tick_hz must be ${TICK_HZ}`);
  }
  for (const [name, bands] of [
    ['speed_points', c.speed_points],
    ['angle_mult_x2', c.angle_mult_x2],
  ] as const) {
    bands.forEach((band, i) => {
      if (![band.lo, band.value].every(Number.isInteger)) {
        throw new Error(`${name}[${i}] must be integers`);
      }
      if (
        band.hi !== null &&
        (!Number.isInteger(band.hi) || band.hi < band.lo)
      ) {
        throw new Error(`${name}[${i}] has an invalid hi`);
      }
      const prev = bands[i - 1];
      if (prev && (prev.hi === null || band.lo !== prev.hi + 1)) {
        throw new Error(`${name} bands must be contiguous and ascending`);
      }
    });
  }
  // q per tick = speed_points × angle_mult_x2 / 10 must be an integer.
  for (const band of c.speed_points) {
    if (band.value % 10 !== 0) {
      throw new Error('speed_points values must be multiples of 10');
    }
  }
}

/**
 * Joins batches into one contiguous timeline. Missing ticks become INACTIVE
 * (no drift, not active). Overlapping ticks throw; deduplicate by seq first.
 */
export function assembleTimeline(
  batches: { tick_start: number; tick_count: number; samples: Samples }[],
): Timeline {
  if (batches.length === 0) {
    return { tick_start: 0, samples: emptySamples(0) };
  }
  const sorted = [...batches].sort((a, b) => a.tick_start - b.tick_start);
  const tickStart = sorted[0].tick_start;
  const last = sorted[sorted.length - 1];
  const total = last.tick_start + last.tick_count - tickStart;
  const out = emptySamples(total);
  out.fl.fill(SampleFlag.INACTIVE);

  let covered = tickStart;
  for (const batch of sorted) {
    assertSampleLengths(batch.samples, batch.tick_count);
    if (batch.tick_start < covered) {
      throw new Error(`Overlapping telemetry at tick ${batch.tick_start}`);
    }
    const offset = batch.tick_start - tickStart;
    for (const key of SAMPLE_KEYS) {
      const src = batch.samples[key];
      for (let i = 0; i < batch.tick_count; i++) out[key][offset + i] = src[i];
    }
    covered = batch.tick_start + batch.tick_count;
  }
  return { tick_start: tickStart, samples: out };
}

function emptySamples(n: number): Samples {
  const make = () => new Array<number>(n).fill(0);
  return {
    px: make(),
    py: make(),
    pz: make(),
    vx: make(),
    vy: make(),
    vz: make(),
    yaw: make(),
    spd: make(),
    slip: make(),
    fl: make(),
    thr: make(),
    brk: make(),
    str: make(),
    hb: make(),
  };
}

function assertSampleLengths(samples: Samples, n: number): void {
  for (const key of SAMPLE_KEYS) {
    if (!Array.isArray(samples[key]) || samples[key].length !== n) {
      throw new Error(`samples.${key} must have ${n} entries`);
    }
  }
}

/**
 * Why a tick is not drifting, or null when it is. Order: inactive (incl.
 * telemetry gaps), collision, grip, angle, speed. Labels only; any reason
 * stops scoring.
 */
function breakReason(
  dkmh: number,
  slip: number,
  fl: number,
  c: ScoringConstants,
): DriftBreak | null {
  const breaking = fl & c.break_flags;
  if (breaking & SampleFlag.INACTIVE) return 'inactive';
  if (breaking & COLLISION_BITS) return 'collision';
  if (breaking & SampleFlag.FULL_GRIP) return 'grip';
  if (
    slip < c.break_below_slip_ddeg ||
    (c.break_above_slip_ddeg !== null && slip > c.break_above_slip_ddeg)
  ) {
    return 'angle';
  }
  if (dkmh < c.break_below_speed_dkmh) return 'speed';
  if (breaking) return 'inactive';
  return null;
}

/**
 * Canonical drift scorer (Drift_Scoring_System_Final, Handoff #8). Speed and
 * slip are recomputed from velocity + yaw; the client's `spd`/`slip` are never
 * used for points. Points are integer quarter-points:
 * q = speed points × angle multiplier × 2 / 10 per drifting tick (1/20 s).
 * Pure and deterministic: same input → same output.
 */
export function scoreTimeline(
  timeline: Timeline,
  constants: ScoringConstants,
  windows: ScoringWindow[] = [],
): ScoreResult {
  const s = timeline.samples;
  const n = s.fl.length;
  assertSampleLengths(s, n);

  const drifts: DriftRecord[] = [];
  const windowQ = windows.map(() => 0);
  let current: DriftRecord | null = null;
  let totalQ = 0;
  let driftTicks = 0;
  let activeTicks = 0;
  let peakDkmh = 0;

  for (let i = 0; i < n; i++) {
    const tick = timeline.tick_start + i;
    const dkmh = speedDkmh(s.vx[i], s.vz[i]);
    const slip = slipDdeg(s.vx[i], s.vz[i], s.yaw[i]);
    const fl = s.fl[i];

    if (
      !(fl & SampleFlag.INACTIVE) &&
      (dkmh >= ACTIVE_MIN_DKMH || s.thr[i] > 0)
    ) {
      activeTicks++;
    }

    const reason = breakReason(dkmh, slip, fl, constants);
    if (reason !== null) {
      if (current) {
        current.end_tick = tick;
        current.break = reason;
        drifts.push(current);
        current = null;
      }
      continue;
    }

    const q =
      (bandValue(constants.speed_points, dkmh) *
        bandValue(constants.angle_mult_x2, slip)) /
      10;
    if (!current) {
      current = {
        start_tick: tick,
        end_tick: tick,
        points_q: 0,
        peak_dkmh: 0,
        break: 'end',
      };
    }
    current.points_q += q;
    current.peak_dkmh = Math.max(current.peak_dkmh, dkmh);
    totalQ += q;
    driftTicks++;
    peakDkmh = Math.max(peakDkmh, dkmh);
    windows.forEach((w, wi) => {
      if (tick >= w.start_tick && tick < w.end_tick) windowQ[wi] += q;
    });
  }
  if (current) {
    current.end_tick = timeline.tick_start + n;
    current.break = 'end';
    drifts.push(current);
  }

  let longestTicks = 0;
  let bestQ = 0;
  for (const d of drifts) {
    longestTicks = Math.max(longestTicks, d.end_tick - d.start_tick);
    bestQ = Math.max(bestQ, d.points_q);
  }

  return {
    drifts,
    total_q: totalQ,
    ticks: n,
    stats: {
      drift_points: Math.floor(totalQ / 4),
      longest_drift_ms: longestTicks * TICK_MS,
      peak_drift_speed_dkmh: peakDkmh,
      best_single_drift: Math.floor(bestQ / 4),
      drift_count: drifts.length,
      drift_ms: driftTicks * TICK_MS,
      active_ms: activeTicks * TICK_MS,
    },
    windows: windows.map((w, wi) => ({
      window: w.window,
      points_q: windowQ[wi],
      points: Math.floor(windowQ[wi] / 4),
    })),
  };
}
