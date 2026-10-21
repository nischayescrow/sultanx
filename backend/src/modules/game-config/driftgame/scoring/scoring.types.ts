// Copied from DriftGame backend/src/modules/scoring/scoring.types.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
/** Telemetry tick rate and length (Handoff #8: server integrates on a fixed 20 Hz tick). */
export const TICK_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;

/** `Samples.fl` bits (contract v1). */
export enum SampleFlag {
  FULL_GRIP = 1,
  HIT_STATIC = 2,
  HIT_CAR = 4,
  AIRBORNE = 8,
  OFF_TRACK = 16,
  INACTIVE = 32,
  RESPAWN = 64,
}

/** Inclusive integer range; `hi: null` = open-ended. */
export interface IntBand {
  lo: number;
  hi: number | null;
  value: number;
}

/** Contract `ScoringConstants` (design-owned; Lobby Config cannot change it). */
export interface ScoringConstants {
  v: number;
  tick_hz: number;
  /** Speed bands in 0.1 km/h → base points per second. */
  speed_points: IntBand[];
  /** Slip-angle bands in 0.1° → angle multiplier × 2 (2 = 1.0×, 5 = 2.5×). */
  angle_mult_x2: IntBand[];
  break_below_slip_ddeg: number;
  break_below_speed_dkmh: number;
  break_above_slip_ddeg: number | null;
  /** `SampleFlag` bits that break a drift. */
  break_flags: number;
}

/** Struct-of-arrays telemetry samples; every array has one entry per tick. */
export interface Samples {
  px: number[];
  py: number[];
  pz: number[];
  vx: number[];
  vy: number[];
  vz: number[];
  yaw: number[];
  spd: number[];
  slip: number[];
  fl: number[];
  thr: number[];
  brk: number[];
  str: number[];
  hb: number[];
}

export const SAMPLE_KEYS: readonly (keyof Samples)[] = [
  'px',
  'py',
  'pz',
  'vx',
  'vy',
  'vz',
  'yaw',
  'spd',
  'slip',
  'fl',
  'thr',
  'brk',
  'str',
  'hb',
];

/** Contiguous samples starting at `tick_start` (absolute match tick). */
export interface Timeline {
  tick_start: number;
  samples: Samples;
}

export type DriftBreak =
  'angle' | 'speed' | 'grip' | 'collision' | 'inactive' | 'end';

export interface DriftRecord {
  start_tick: number;
  /** Exclusive. */
  end_tick: number;
  /** Quarter-points (4 q = 1 drift point). */
  points_q: number;
  peak_dkmh: number;
  break: DriftBreak;
}

/** Contract `MatchStats`. Points are floored from quarter-points. */
export interface MatchStats {
  drift_points: number;
  longest_drift_ms: number;
  peak_drift_speed_dkmh: number;
  best_single_drift: number;
  drift_count: number;
  drift_ms: number;
  active_ms: number;
}

export interface ScoringWindow {
  window: number;
  start_tick: number;
  /** Exclusive. */
  end_tick: number;
}

export interface WindowPoints {
  window: number;
  points_q: number;
  points: number;
}

export interface ScoreResult {
  drifts: DriftRecord[];
  stats: MatchStats;
  /** Exact total in quarter-points; compare thresholds against this. */
  total_q: number;
  windows: WindowPoints[];
  ticks: number;
}
