import {
  ExpBand,
  ExpLineId,
  LeaverRule,
  RewardRulesV2,
  StreakTier,
} from '@/modules/score-config/types/reward-rules.types';

/** How a participant's match ended for rewards (Drift Duel R12/R14, Elimination R7/R12). */
export type SettleExit = 'completed' | 'quit' | 'disconnect';

export type MatchOutcome = 'win' | 'loss' | 'draw';

/** Server stats a reward line reads (canonical scorer units). */
export interface ExpStats {
  drift_points: number;
  longest_drift_ms: number;
  /** 0.1 km/h. */
  peak_drift_speed_dkmh: number;
}

export interface ExpLine {
  id: ExpLineId;
  input: number | string | boolean;
  exp: number;
}

export interface ExpBreakdown {
  lines: ExpLine[];
  base: number;
  position_multiplier_pct: number;
  final: number;
}

export interface MatchRcBreakdown {
  /** floor(final EXP ÷ rc_divisor). */
  from_exp: number;
  /** Base pay per completed Duel/Elimination match (0 on a quit or disconnect). */
  base_pay: number;
  /** Before the Prosperity Index (the ledger applies it). */
  base: number;
}

/** Step table: the highest row whose `from` the value reaches (half-open, G-10). */
export function bandExp(bands: ExpBand[] | undefined, value: number): number {
  let exp = 0;
  for (const band of [...(bands ?? [])].sort((a, b) => a.from - b.from)) {
    if (value >= band.from) exp = band.exp;
  }
  return exp;
}

/** MO-02: the highest tier the streak (this win included) reaches. */
export function streakExp(tiers: StreakTier[] | undefined, streak: number) {
  let exp = 0;
  for (const tier of tiers ?? []) {
    if (streak >= tier.min_wins && tier.exp > exp) exp = tier.exp;
  }
  return exp;
}

/**
 * Drift Duel R3 / H-#9: a draw when the scores are within 0.5 % of the
 * higher score (|a − b| ≤ 0.5 % × higher), e.g. 10,000 vs 9,950 = draw,
 * 10,000 vs 9,949 = win.
 */
export function duelOutcome(
  mine: number,
  theirs: number,
  toleranceBp: number,
): MatchOutcome {
  const higher = Math.max(mine, theirs);
  if (Math.abs(mine - theirs) * 10_000 <= higher * toleranceBp) return 'draw';
  return mine > theirs ? 'win' : 'loss';
}

function dpLines(rules: RewardRulesV2, stats: ExpStats): ExpLine[] {
  const dp01 = rules.dp01!;
  return [
    {
      id: ExpLineId.DP_01,
      input: stats.drift_points,
      exp: Math.min(
        dp01.max_exp,
        Math.floor(Math.max(0, stats.drift_points) / dp01.points_per_exp),
      ),
    },
    {
      id: ExpLineId.DP_02,
      input: stats.longest_drift_ms / 1000,
      exp: bandExp(rules.dp02_bands, stats.longest_drift_ms),
    },
    {
      id: ExpLineId.DP_03,
      input: stats.peak_drift_speed_dkmh / 10,
      exp: bandExp(rules.dp03_bands, stats.peak_drift_speed_dkmh),
    },
  ];
}

function leaverRule(rules: RewardRulesV2, exit: SettleExit): LeaverRule | null {
  if (exit === 'completed') return null;
  return exit === 'quit'
    ? (rules.leaver?.quit ?? null)
    : (rules.leaver?.disconnect ?? null);
}

function keep(lines: ExpLine[], rule: LeaverRule | null): ExpLine[] {
  if (!rule) return lines;
  return lines.filter((l) => rule.exp_lines.includes(l.id));
}

function sum(lines: ExpLine[]): number {
  return lines.reduce((total, l) => total + l.exp, 0);
}

export interface DuelExpInput {
  rules: RewardRulesV2;
  stats: ExpStats;
  outcome: MatchOutcome;
  exit: SettleExit;
  /** Consecutive wins this session including this match (0 unless a win). */
  streak: number;
  /** First Drift Duel of the Riyadh day (EB-01). */
  firstOfDay: boolean;
}

/**
 * Drift Duel EXP (DP-01…EB-01). A quit or disconnect keeps only the leaver
 * lines (DP lines: no result, streak or first-match bonus, Drift Duel R12/R14).
 */
export function duelExp(input: DuelExpInput): ExpBreakdown {
  const { rules, outcome } = input;
  const lines: ExpLine[] = [
    ...dpLines(rules, input.stats),
    { id: ExpLineId.MO_01, input: outcome, exp: rules.mo01![outcome] },
    {
      id: ExpLineId.MO_02,
      input: outcome === 'win' ? input.streak : 0,
      exp: outcome === 'win' ? streakExp(rules.mo02_tiers, input.streak) : 0,
    },
    {
      id: ExpLineId.EB_01,
      input: input.firstOfDay,
      exp: input.firstOfDay ? (rules.eb01_exp ?? 0) : 0,
    },
  ];
  const kept = keep(lines, leaverRule(rules, input.exit));
  const base = sum(kept);
  return {
    lines: kept,
    base,
    position_multiplier_pct: 100,
    final: base,
  };
}

export interface EliminationExpInput {
  rules: RewardRulesV2;
  stats: ExpStats;
  /** Finish position 1–5 (a draw = 1, a leaver = the lowest open position). */
  position: number;
  /** Every survivor tied at a cut (Elimination R17): not a win. */
  draw: boolean;
  exit: SettleExit;
  /** Consecutive 1st places this session including this match (0 unless a win). */
  streak: number;
  firstOfDay: boolean;
}

/**
 * Elimination EXP: (DP-01 + DP-02 + DP-03 + SV-01 + MO-02 + EB-01) × the
 * position multiplier, rounded down (Elimination R13). A leaver keeps the DP
 * lines and SV-01 at the lowest open position, with that multiplier (R21).
 */
export function eliminationExp(input: EliminationExpInput): ExpBreakdown {
  const { rules, position } = input;
  const idx = Math.min(Math.max(position, 1), rules.sv01!.length) - 1;
  const won = position === 1 && !input.draw;
  const lines: ExpLine[] = [
    ...dpLines(rules, input.stats),
    { id: ExpLineId.SV_01, input: position, exp: rules.sv01![idx] },
    {
      id: ExpLineId.MO_02,
      input: won ? input.streak : 0,
      exp: won ? streakExp(rules.mo02_tiers, input.streak) : 0,
    },
    {
      id: ExpLineId.EB_01,
      input: input.firstOfDay,
      exp: input.firstOfDay ? (rules.eb01_exp ?? 0) : 0,
    },
  ];
  const rule = leaverRule(rules, input.exit);
  const kept = keep(lines, rule);
  const base = sum(kept);
  const pct =
    rule && !rule.apply_multiplier
      ? 100
      : (rules.position_multiplier_pct?.[idx] ?? 100);
  return {
    lines: kept,
    base,
    position_multiplier_pct: pct,
    final: Math.floor((base * pct) / 100),
  };
}

/**
 * Match RC before the Prosperity Index: floor(final EXP ÷ 5) + Base pay on a
 * completed Drift Duel / Elimination match (Drift Duel R7, Elimination R7;
 * no Base pay on a quit or disconnect).
 */
export function matchRc(
  rules: RewardRulesV2,
  finalExp: number,
  exit: SettleExit,
  basePayRc: number,
): MatchRcBreakdown {
  const divisor = rules.rc_divisor ?? 0;
  const fromExp = divisor > 0 ? Math.floor(Math.max(0, finalExp) / divisor) : 0;
  const basePay = exit === 'completed' ? basePayRc : 0;
  return { from_exp: fromExp, base_pay: basePay, base: fromExp + basePay };
}

/** Training R8/R12: LXP = floor(drift points ÷ 200) per session (before the daily cap). */
export function trainingLxp(rules: RewardRulesV2, driftPoints: number): number {
  const perLxp = rules.training?.points_per_lxp ?? 0;
  if (perLxp <= 0) return 0;
  return Math.floor(Math.max(0, driftPoints) / perLxp);
}
