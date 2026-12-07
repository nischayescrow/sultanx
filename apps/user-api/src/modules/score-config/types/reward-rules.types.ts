import type { GameModeCode } from '@/modules/gamemode/types/game-mode-code';

/** EXP line ids from the Drift Duel / Elimination / Training sheets. */
export enum ExpLineId {
  DP_01 = 'DP-01',
  DP_02 = 'DP-02',
  DP_03 = 'DP-03',
  MO_01 = 'MO-01',
  MO_02 = 'MO-02',
  EB_01 = 'EB-01',
  SV_01 = 'SV-01',
  TR_07 = 'TR-07',
}

/**
 * Step table row: a value earns `exp` from `from` (inclusive) up to the next
 * row's `from` (exclusive). Half-open, lower bound inclusive (P1 gap G-10).
 */
export interface ExpBand {
  from: number;
  exp: number;
}

export interface StreakTier {
  /** Applies from this many consecutive wins; the highest tier reached wins. */
  min_wins: number;
  exp: number;
}

/** EXP lines a quitter / disconnecter keeps (H-#5; Elimination per gap G-07). */
export interface LeaverRule {
  exp_lines: ExpLineId[];
  /** Elimination: the lowest open position at the time of leaving. */
  position: 'lowest_open' | null;
  /** Elimination: apply that position's multiplier to the kept lines. */
  apply_multiplier: boolean;
}

export interface TrainingRewardRule {
  /** TR-R8: 200 drift points = 1 LXP. */
  points_per_lxp: number;
  /** TR-R9: 150 LXP per Riyadh day. */
  daily_cap_lxp: number;
  /** Gap G-11: floor per session; the cap day is the Riyadh day at conversion. */
  rounding: 'floor_per_session';
  cap_day: 'conversion_day';
}

export interface ClubRewardRule {
  /** DC-R17: top 3 get 3 / 2 / 1 RC. */
  prizes_rc: number[];
  /** DC-R9: 30 RC per player per Riyadh day, counted on RC paid after the Prosperity Index (Drift Club #9). */
  daily_cap_rc: number;
  /** H-#10: RC challenges pay only with ≥ 2 human players. */
  min_humans: number;
  /** DC-R14: private rooms give no progression. */
  public_only: boolean;
  /** H-#10: tied players share the higher prize; the next place is skipped. */
  tie_policy: 'share_higher_skip_next';
}

/**
 * Reward rules v2 per mode: the GDD tables as data (P1 T08). Fields a mode
 * does not use are absent. Units follow the server stats: DP-02 bands in ms,
 * DP-03 bands in 0.1 km/h (dkmh).
 */
export interface RewardRulesV2 {
  v: 2;
  /** Canonical mode code (Handoff D8). */
  mode: GameModeCode;
  /** Where the values come from; `gdd` = transcribed from the GDD sheets. */
  source: string;
  /** RC = floor(EXP ÷ rc_divisor) (DD-R7, EL-R7). Absent for modes that pay no match RC. */
  rc_divisor?: number;
  /** Gap G-06: minimum drift points for any reward; 0 = no rule. */
  min_drift_points_to_pay?: number;
  dp01?: { points_per_exp: number; max_exp: number };
  dp02_bands?: ExpBand[];
  dp03_bands?: ExpBand[];
  mo01?: {
    win: number;
    draw: number;
    loss: number;
    /** H-#9: draw when |a − b| ≤ this many basis points of the higher score (50 = 0.5 %). */
    draw_tolerance_bp: number;
  };
  mo02_tiers?: StreakTier[];
  eb01_exp?: number;
  /** SV-01 by finish position, index 0 = 1st. */
  sv01?: number[];
  /** Elimination position multiplier in %, index 0 = 1st; each ≤ 100. */
  position_multiplier_pct?: number[];
  /** Gap G-05: everyone tied at a cut → draw; survivors take their best spanned position. */
  draw_policy?: 'best_spanned_position';
  /** Gap G-17: a voided Duel player scores 0, so the opponent wins. */
  void_opponent_outcome?: 'opponent_wins';
  leaver?: { quit: LeaverRule; disconnect: LeaverRule };
  training?: TrainingRewardRule;
  club?: ClubRewardRule;
}
