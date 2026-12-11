import { TIME_DILATION_SLACK_TICKS } from '@/modules/telemetry/telemetry.constants';

/**
 * `physics.v1` / `anti_cheat.v1` (P1 plan §2.5). Engineering placeholders,
 * to be calibrated from P2 recordings; a match pins the version as
 * `claims.config.physics_v`. Distances in cm, speeds in 0.1 km/h.
 */
export interface AntiCheatThresholds {
  v: number;
  /** Max speed per car model (km/h); `default` until SX-100 parity data. */
  max_speed_kmh_by_model: Record<string, number>;
  max_accel_ms2: number;
  implied_collision_decel_ms2: number;
  /** |Δpos − v·dt| above max(ratio × |v·dt|, min_cm) on more than `max_breach_ratio` of ticks. */
  pos_vel_tolerance: {
    ratio: number;
    min_cm: number;
    max_breach_ratio: number;
  };
  time_dilation_slack_ticks: number;
  /** Client spd/slip vs server on at least `min_ok_ratio` of ticks; HUD/summary within `points_ratio`. */
  client_divergence: {
    spd_dkmh: number;
    slip_ddeg: number;
    min_ok_ratio: number;
    points_ratio: number;
  };
  /** Best lag ≤ max_lag_ms; above dist_cm on more than max_breach_ratio of samples. */
  observation_divergence: {
    max_lag_ms: number;
    dist_cm: number;
    max_breach_ratio: number;
  };
  car_contact_radius_cm: number;
  /**
   * BF49 (QA TC-557, Drift Scoring §8: a collision with an obstacle stops
   * scoring): a tick reporting at least `min_dkmh` whose horizontal move is
   * under `max_move_ratio` × v·dt is a car pinned on a wall (implied
   * HIT_STATIC, no finding).
   */
  wedge: { min_dkmh: number; max_move_ratio: number };
  outlier_z: number;
  outlier_history: number;
  /** Engineering: fewer validated matches than this → no z-score. */
  outlier_min_history: number;
  /** Matches against the same opponent per Riyadh day before REVIEW (alt-farm). */
  repeat_opponent_per_day: number;
}

export const ANTI_CHEAT_V1: AntiCheatThresholds = {
  v: 1,
  max_speed_kmh_by_model: { default: 280 },
  max_accel_ms2: 15,
  implied_collision_decel_ms2: 35,
  pos_vel_tolerance: { ratio: 0.25, min_cm: 50, max_breach_ratio: 0.05 },
  time_dilation_slack_ticks: TIME_DILATION_SLACK_TICKS,
  client_divergence: {
    spd_dkmh: 30,
    slip_ddeg: 30,
    min_ok_ratio: 0.95,
    points_ratio: 0.02,
  },
  observation_divergence: {
    max_lag_ms: 500,
    dist_cm: 800,
    max_breach_ratio: 0.1,
  },
  car_contact_radius_cm: 250,
  wedge: { min_dkmh: 400, max_move_ratio: 0.25 },
  outlier_z: 4,
  outlier_history: 50,
  outlier_min_history: 10,
  repeat_opponent_per_day: 6,
};

const BY_VERSION: Readonly<Record<number, AntiCheatThresholds>> = {
  1: ANTI_CHEAT_V1,
};

export function thresholdsFor(version: number): AntiCheatThresholds {
  const thresholds = BY_VERSION[version];
  if (!thresholds)
    throw new Error(`Unknown physics/anti-cheat version ${version}`);
  return thresholds;
}
