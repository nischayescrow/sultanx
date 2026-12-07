import { batchHash, signBatch } from '../contract/batch-signature';
import { slipDdeg, speedDkmh } from '../quantize';
import {
  DriftBreak,
  DriftRecord,
  MatchStats,
  SampleFlag,
  Samples,
  TICK_HZ,
  TICK_MS,
} from '../scoring.types';

/**
 * Builds the shared golden vectors (`contract/golden/*.json`). Expected values
 * come straight from the GDD tables in km/h and degrees (below), not from the
 * scorer, so the scorer test is an independent check. Unity P2 must reproduce
 * every `expected` block exactly.
 */

export const GOLDEN_TEST_KEY = Buffer.alloc(32, 7).toString('base64');
const GOLDEN_MATCH_ID = '000000000000000000000001';
const GOLDEN_TICKET_ID = '01J0000000000000000000000G';
const BREAK_FLAGS =
  SampleFlag.FULL_GRIP |
  SampleFlag.HIT_STATIC |
  SampleFlag.HIT_CAR |
  SampleFlag.INACTIVE;

export interface Segment {
  ticks: number;
  /** Speed in km/h, 0.1 precision. */
  kmh: number;
  /** Slip angle in degrees, 0.1 precision. */
  deg: number;
  flags?: number;
  throttle?: number;
}

export interface GoldenRecipe {
  name: string;
  description: string;
  /** Car heading in centi-degrees, held for the whole vector. */
  yawCdeg: number;
  batchTicks: number;
  segments: Segment[];
}

export interface GoldenBatch {
  v: 1;
  match_id: string;
  ticket_id: string;
  slot: number;
  seq: number;
  tick_start: number;
  tick_count: number;
  prev_hash: string | null;
  samples: Samples;
  events: unknown[];
  observed: unknown[];
  hud: { points_total: number };
  sig: string;
}

export interface GoldenVector {
  name: string;
  description: string;
  constants_v: number;
  test_key: string;
  batches: GoldenBatch[];
  expected: { stats: MatchStats; drifts: DriftRecord[] };
}

/** GDD speed points (Drift_Scoring_System_Final §5, Handoff #8 half-open bands). */
export function gddSpeedPoints(kmh: number): number {
  if (kmh < 40) return 0;
  if (kmh < 60) return 20;
  if (kmh < 120) return 30;
  if (kmh < 200) return 40;
  return 50;
}

/** GDD angle multiplier (Drift_Scoring_System_Final §4, Handoff #8). */
export function gddAngleMultiplier(deg: number): number {
  if (deg < 40) return 1.0;
  if (deg < 60) return 1.5;
  if (deg < 80) return 2.0;
  if (deg <= 100) return 2.5;
  if (deg <= 120) return 1.5;
  return 1.0;
}

/** Why a recipe tick does not drift (GDD §8 breaks), or null when it drifts. */
function gddBreak(seg: Segment): DriftBreak | null {
  const flags = (seg.flags ?? 0) & BREAK_FLAGS;
  if (flags & SampleFlag.INACTIVE) return 'inactive';
  if (flags & (SampleFlag.HIT_STATIC | SampleFlag.HIT_CAR)) return 'collision';
  if (flags & SampleFlag.FULL_GRIP) return 'grip';
  if (seg.deg < 10) return 'angle';
  if (seg.kmh < 40) return 'speed';
  if (flags) return 'inactive';
  return null;
}

/** Integer velocity (cm/s) whose quantised speed and slip hit the targets exactly. */
export function synthVelocity(
  kmh: number,
  deg: number,
  yawCdeg: number,
): { vx: number; vz: number } {
  const targetDkmh = Math.round(kmh * 10);
  const targetDdeg = Math.round(deg * 10);
  if (targetDkmh === 0) {
    if (targetDdeg !== 0) throw new Error('A stopped car has no slip angle');
    return { vx: 0, vz: 0 };
  }
  const speedCm = targetDkmh / 0.36;
  const dir = ((yawCdeg / 100 + deg) * Math.PI) / 180;
  const baseX = Math.round(speedCm * Math.sin(dir));
  const baseZ = Math.round(speedCm * Math.cos(dir));
  const steps: [number, number][] = [];
  for (let dx = -4; dx <= 4; dx++) {
    for (let dz = -4; dz <= 4; dz++) steps.push([dx, dz]);
  }
  steps.sort(
    (a, b) =>
      Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])),
  );
  for (const [dx, dz] of steps) {
    const vx = baseX + dx;
    const vz = baseZ + dz;
    if (
      speedDkmh(vx, vz) === targetDkmh &&
      slipDdeg(vx, vz, yawCdeg) === targetDdeg
    ) {
      return { vx, vz };
    }
  }
  throw new Error(`No integer velocity for ${kmh} km/h at ${deg}°`);
}

export function buildGoldenVector(recipe: GoldenRecipe): GoldenVector {
  const ticks: Segment[] = recipe.segments.flatMap((seg) =>
    Array.from({ length: seg.ticks }, () => seg),
  );
  const n = ticks.length;
  const samples: Samples = {
    px: [],
    py: [],
    pz: [],
    vx: [],
    vy: [],
    vz: [],
    yaw: [],
    spd: [],
    slip: [],
    fl: [],
    thr: [],
    brk: [],
    str: [],
    hb: [],
  };

  // Expected values from the GDD tables (km/h, degrees), tick by tick.
  const drifts: DriftRecord[] = [];
  let current: DriftRecord | null = null;
  let totalQ = 0;
  let driftTicks = 0;
  let activeTicks = 0;
  let peakDkmh = 0;
  const qAfterTick: number[] = [];
  let x = 0;
  let z = 0;

  for (let tick = 0; tick < n; tick++) {
    const seg = ticks[tick];
    const { vx, vz } = synthVelocity(seg.kmh, seg.deg, recipe.yawCdeg);
    x += (vx * TICK_MS) / 1000;
    z += (vz * TICK_MS) / 1000;
    const flags = seg.flags ?? 0;
    const throttle = seg.throttle ?? (seg.kmh > 0 ? 100 : 0);
    samples.px.push(Math.round(x));
    samples.py.push(0);
    samples.pz.push(Math.round(z));
    samples.vx.push(vx);
    samples.vy.push(0);
    samples.vz.push(vz);
    samples.yaw.push(recipe.yawCdeg);
    samples.spd.push(Math.round(seg.kmh * 10));
    samples.slip.push(Math.round(seg.deg * 10));
    samples.fl.push(flags);
    samples.thr.push(throttle);
    samples.brk.push(0);
    samples.str.push(seg.deg > 0 ? -60 : 0);
    samples.hb.push(0);

    if (!(flags & SampleFlag.INACTIVE) && (seg.kmh >= 5 || throttle > 0)) {
      activeTicks++;
    }

    const reason = gddBreak(seg);
    if (reason !== null) {
      if (current) {
        current.end_tick = tick;
        current.break = reason;
        drifts.push(current);
        current = null;
      }
    } else {
      // points per tick = speed pts × multiplier / 20; in quarter-points ×4.
      const q = (gddSpeedPoints(seg.kmh) * gddAngleMultiplier(seg.deg)) / 5;
      const dkmh = Math.round(seg.kmh * 10);
      current ??= {
        start_tick: tick,
        end_tick: tick,
        points_q: 0,
        peak_dkmh: 0,
        break: 'end',
      };
      current.points_q += q;
      current.peak_dkmh = Math.max(current.peak_dkmh, dkmh);
      totalQ += q;
      driftTicks++;
      peakDkmh = Math.max(peakDkmh, dkmh);
    }
    qAfterTick.push(totalQ);
  }
  if (current) {
    current.end_tick = n;
    drifts.push(current);
  }

  const stats: MatchStats = {
    drift_points: Math.floor(totalQ / 4),
    longest_drift_ms:
      Math.max(0, ...drifts.map((d) => d.end_tick - d.start_tick)) * TICK_MS,
    peak_drift_speed_dkmh: peakDkmh,
    best_single_drift: Math.floor(
      Math.max(0, ...drifts.map((d) => d.points_q)) / 4,
    ),
    drift_count: drifts.length,
    drift_ms: driftTicks * TICK_MS,
    active_ms: activeTicks * TICK_MS,
  };

  const batches: GoldenBatch[] = [];
  let prevHash: string | null = null;
  for (let start = 0, seq = 0; start < n; start += recipe.batchTicks, seq++) {
    const count = Math.min(recipe.batchTicks, n - start);
    const slice = {} as Samples;
    for (const key of Object.keys(samples) as (keyof Samples)[]) {
      slice[key] = samples[key].slice(start, start + count);
    }
    const unsigned: Omit<GoldenBatch, 'sig'> = {
      v: 1,
      match_id: GOLDEN_MATCH_ID,
      ticket_id: GOLDEN_TICKET_ID,
      slot: 0,
      seq,
      tick_start: start,
      tick_count: count,
      prev_hash: prevHash,
      samples: slice,
      events: [],
      observed: [],
      hud: { points_total: Math.floor(qAfterTick[start + count - 1] / 4) },
    };
    const batch: GoldenBatch = {
      ...unsigned,
      sig: signBatch(unsigned, GOLDEN_TEST_KEY),
    };
    prevHash = batchHash(batch as unknown as Record<string, unknown>);
    batches.push(batch);
  }

  return {
    name: recipe.name,
    description: recipe.description,
    constants_v: 1,
    test_key: GOLDEN_TEST_KEY,
    batches,
    expected: { stats, drifts },
  };
}

const sec = (s: number) => Math.round(s * TICK_HZ);
const straight = (ticks: number, kmh: number): Segment => ({
  ticks,
  kmh,
  deg: 0,
});

/** Shared golden vectors (contract v1). File name = `${name}.json`. */
export const GOLDEN_RECIPES: GoldenRecipe[] = [
  {
    name: 'gv01_ds7_240pts',
    description:
      'Drift_Scoring_System_Final §7: 75°, 150 km/h, 3 s = 240 points (40 × 2.0 × 3).',
    yawCdeg: 4500,
    batchTicks: 100,
    segments: [
      straight(sec(1), 150),
      { ticks: sec(3), kmh: 150, deg: 75 },
      straight(sec(1), 150),
    ],
  },
  {
    name: 'gv02_speed_band_edges',
    description:
      'Speed bands at 85° (2.5×): 39.9 none · 40.0/59.9 → 20 · 60.0/119.9 → 30 · 120.0/199.9 → 40 · 200.0 → 50 pts/s, 1 s each.',
    yawCdeg: 0,
    batchTicks: 100,
    segments: [39.9, 40.0, 59.9, 60.0, 119.9, 120.0, 199.9, 200.0]
      .flatMap((kmh) => [
        straight(sec(0.5), kmh),
        { ticks: sec(1), kmh, deg: 85 },
      ])
      .concat([straight(sec(0.5), 150)]),
  },
  {
    name: 'gv03_angle_band_edges',
    description:
      'Angle bands at 150 km/h (40 pts/s): 9.9° none · 10.0/39.9 → 1.0× · 40.0/59.9 → 1.5× · 60.0/79.9 → 2.0× · 80.0/100.0 → 2.5× · 100.1/120.0 → 1.5× · 120.1/179.0 → 1.0×, 1 s each.',
    yawCdeg: 27000,
    batchTicks: 100,
    segments: [
      9.9, 10.0, 39.9, 40.0, 59.9, 60.0, 79.9, 80.0, 100.0, 100.1, 120.0, 120.1,
      179.0,
    ]
      .flatMap((deg) => [
        straight(sec(0.5), 150),
        { ticks: sec(1), kmh: 150, deg },
      ])
      .concat([straight(sec(0.5), 150)]),
  },
  {
    name: 'gv04_drift_breaks',
    description:
      'A 150 km/h, 85° drift broken in turn by full grip, a static hit, a car hit, an inactive tick and a drop to 39.9 km/h; the last drift runs to the end.',
    yawCdeg: 9000,
    batchTicks: 100,
    segments: [
      { ticks: sec(1), kmh: 150, deg: 85 },
      { ticks: 1, kmh: 150, deg: 85, flags: SampleFlag.FULL_GRIP },
      { ticks: sec(1), kmh: 150, deg: 85 },
      { ticks: 1, kmh: 150, deg: 85, flags: SampleFlag.HIT_STATIC },
      { ticks: sec(1), kmh: 150, deg: 85 },
      { ticks: 1, kmh: 150, deg: 85, flags: SampleFlag.HIT_CAR },
      { ticks: sec(1), kmh: 150, deg: 85 },
      { ticks: 1, kmh: 150, deg: 85, flags: SampleFlag.INACTIVE },
      { ticks: sec(1), kmh: 150, deg: 85 },
      { ticks: 1, kmh: 39.9, deg: 85 },
      { ticks: sec(1), kmh: 150, deg: 85 },
    ],
  },
  {
    name: 'gv05_wall_wedge',
    description:
      'Training_Mode validation "wall-wedge exploit": car pinned against a wall at full throttle → 0 points (collision on every tick, no speed).',
    yawCdeg: 9000,
    batchTicks: 100,
    segments: [
      {
        ticks: sec(5),
        kmh: 0,
        deg: 0,
        flags: SampleFlag.HIT_STATIC,
        throttle: 100,
      },
    ],
  },
  {
    name: 'gv06_multi_batch_chain',
    description:
      'The 240-point drift of gv01 sent as five 20-tick batches: checks assembly and the prev_hash chain.',
    yawCdeg: 4500,
    batchTicks: 20,
    segments: [
      straight(sec(1), 150),
      { ticks: sec(3), kmh: 150, deg: 75 },
      straight(sec(1), 150),
    ],
  },
];
