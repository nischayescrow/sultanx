import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ExpBand, ExpLineId, RewardRulesV2 } from '../types/reward-rules.types';

/** DP-02 Longest Drift (ms): 0–5 s 0 · 5–10 s 3 · 10–20 s 6 · 20–40 s 10 · 40–60 s 16 · 60 s+ 20. */
const DP02_BANDS: ExpBand[] = [
  { from: 0, exp: 0 },
  { from: 5_000, exp: 3 },
  { from: 10_000, exp: 6 },
  { from: 20_000, exp: 10 },
  { from: 40_000, exp: 16 },
  { from: 60_000, exp: 20 },
];

/** DP-03 Peak Drift Speed (0.1 km/h): <72 0 · 72–108 4 · 108–144 8 · 144–180 12 · 180+ 15. */
const DP03_BANDS: ExpBand[] = [
  { from: 0, exp: 0 },
  { from: 720, exp: 4 },
  { from: 1_080, exp: 8 },
  { from: 1_440, exp: 12 },
  { from: 1_800, exp: 15 },
];

const DP_LINES = [ExpLineId.DP_01, ExpLineId.DP_02, ExpLineId.DP_03];

/**
 * Reward rules v2 from the GDD (Drift_Duel_Scoring, Elimination_Scoring,
 * Training_Mode, Drift_Club) with Handoff §5 overrides and the P1 plan gap
 * defaults (G-05, G-06, G-07, G-10, G-11, G-17). Used when the active
 * score config has no `rules`; migration 20261019100000 seeds the same values.
 */
export const DEFAULT_REWARD_RULES: Readonly<
  Partial<Record<GameModeCode, RewardRulesV2>>
> = {
  [GameModeCode.DRIFT_DUEL]: {
    v: 2,
    mode: GameModeCode.DRIFT_DUEL,
    source: 'gdd',
    rc_divisor: 5,
    min_drift_points_to_pay: 0,
    dp01: { points_per_exp: 500, max_exp: 40 },
    dp02_bands: DP02_BANDS,
    dp03_bands: DP03_BANDS,
    mo01: { win: 30, draw: 18, loss: 10, draw_tolerance_bp: 50 },
    mo02_tiers: [
      { min_wins: 2, exp: 5 },
      { min_wins: 3, exp: 10 },
      { min_wins: 4, exp: 15 },
      { min_wins: 5, exp: 20 },
    ],
    eb01_exp: 15,
    void_opponent_outcome: 'opponent_wins',
    leaver: {
      quit: { exp_lines: DP_LINES, position: null, apply_multiplier: false },
      disconnect: {
        exp_lines: DP_LINES,
        position: null,
        apply_multiplier: false,
      },
    },
  },
  [GameModeCode.ELIMINATION]: {
    v: 2,
    mode: GameModeCode.ELIMINATION,
    source: 'gdd',
    rc_divisor: 5,
    min_drift_points_to_pay: 0,
    dp01: { points_per_exp: 1_500, max_exp: 30 },
    dp02_bands: DP02_BANDS,
    dp03_bands: DP03_BANDS,
    sv01: [20, 15, 10, 5, 0],
    mo02_tiers: [
      { min_wins: 2, exp: 8 },
      { min_wins: 3, exp: 14 },
      { min_wins: 4, exp: 20 },
    ],
    eb01_exp: 15,
    position_multiplier_pct: [100, 75, 55, 40, 30],
    draw_policy: 'best_spanned_position',
    leaver: {
      quit: {
        exp_lines: [...DP_LINES, ExpLineId.SV_01],
        position: 'lowest_open',
        apply_multiplier: true,
      },
      disconnect: {
        exp_lines: [...DP_LINES, ExpLineId.SV_01],
        position: 'lowest_open',
        apply_multiplier: true,
      },
    },
  },
  [GameModeCode.TRAINING]: {
    v: 2,
    mode: GameModeCode.TRAINING,
    source: 'gdd',
    training: {
      points_per_lxp: 200,
      daily_cap_lxp: 150,
      rounding: 'floor_per_session',
      cap_day: 'conversion_day',
    },
  },
  [GameModeCode.DRIFT_CLUB]: {
    v: 2,
    mode: GameModeCode.DRIFT_CLUB,
    source: 'gdd',
    club: {
      prizes_rc: [3, 2, 1],
      daily_cap_rc: 30,
      min_humans: 2,
      public_only: true,
      tie_policy: 'share_higher_skip_next',
    },
  },
};
