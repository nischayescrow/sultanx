// Copied from DriftGame backend/src/modules/scoring/constants.v1.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import { SampleFlag, ScoringConstants, TICK_HZ } from './scoring.types';

/**
 * Canonical drift scoring constants v1 (Drift_Scoring_System_Final §4–§8,
 * Handoff #8 half-open bands). Must equal `contract/scoring.v1.json`, which
 * Unity P2 copies (a spec enforces this).
 *
 * Speed (0.1 km/h): <40 → 0 · 40–<60 → 20 · 60–<120 → 30 · 120–<200 → 40 · ≥200 → 50.
 * Angle (0.1°): <40 → 1.0× · 40–<60 → 1.5× · 60–<80 → 2.0× · 80–100 → 2.5× ·
 * >100–120 → 1.5× · >120 → 1.0×. Breaks: slip <10°, speed <40 km/h, full grip,
 * any collision, inactive.
 */
export const SCORING_CONSTANTS_V1: ScoringConstants = {
  v: 1,
  tick_hz: TICK_HZ,
  speed_points: [
    { lo: 0, hi: 399, value: 0 },
    { lo: 400, hi: 599, value: 20 },
    { lo: 600, hi: 1199, value: 30 },
    { lo: 1200, hi: 1999, value: 40 },
    { lo: 2000, hi: null, value: 50 },
  ],
  angle_mult_x2: [
    { lo: 0, hi: 399, value: 2 },
    { lo: 400, hi: 599, value: 3 },
    { lo: 600, hi: 799, value: 4 },
    { lo: 800, hi: 1000, value: 5 },
    { lo: 1001, hi: 1200, value: 3 },
    { lo: 1201, hi: 1800, value: 2 },
  ],
  break_below_slip_ddeg: 100,
  break_below_speed_dkmh: 400,
  break_above_slip_ddeg: null,
  break_flags:
    SampleFlag.FULL_GRIP |
    SampleFlag.HIT_STATIC |
    SampleFlag.HIT_CAR |
    SampleFlag.INACTIVE,
};
