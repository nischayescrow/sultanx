import { ExpBand, RewardRulesV2, StreakTier } from './types/reward-rules.types';

const isWhole = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 0;

function checkBands(name: string, bands: ExpBand[], errors: string[]): void {
  if (bands.length === 0 || bands[0].from !== 0) {
    errors.push(`${name} must start at 0`);
  }
  bands.forEach((band, i) => {
    if (!isWhole(band.from) || !isWhole(band.exp)) {
      errors.push(`${name}[${i}] must be whole numbers ≥ 0`);
    }
    if (i > 0 && band.from <= bands[i - 1].from) {
      errors.push(`${name}[${i}].from must increase`);
    }
  });
}

function checkTiers(tiers: StreakTier[], errors: string[]): void {
  tiers.forEach((tier, i) => {
    if (!isWhole(tier.min_wins) || tier.min_wins < 2 || !isWhole(tier.exp)) {
      errors.push(`mo02_tiers[${i}] needs min_wins ≥ 2 and exp ≥ 0`);
    }
    if (i > 0 && tier.min_wins <= tiers[i - 1].min_wins) {
      errors.push(`mo02_tiers[${i}].min_wins must increase`);
    }
  });
}

/**
 * Structural checks for reward rules v2; returns the problems found.
 * A position multiplier above 100 % is never allowed (multipliers only reduce EXP).
 */
export function rewardRulesErrors(rules: RewardRulesV2): string[] {
  const errors: string[] = [];
  if (rules.v !== 2) errors.push('v must be 2');
  if (
    rules.rc_divisor !== undefined &&
    (!isWhole(rules.rc_divisor) || rules.rc_divisor < 1)
  ) {
    errors.push('rc_divisor must be a whole number ≥ 1');
  }
  if (rules.dp01) {
    if (!isWhole(rules.dp01.points_per_exp) || rules.dp01.points_per_exp < 1) {
      errors.push('dp01.points_per_exp must be ≥ 1');
    }
    if (!isWhole(rules.dp01.max_exp)) errors.push('dp01.max_exp must be ≥ 0');
  }
  if (rules.dp02_bands) checkBands('dp02_bands', rules.dp02_bands, errors);
  if (rules.dp03_bands) checkBands('dp03_bands', rules.dp03_bands, errors);
  if (rules.mo02_tiers) checkTiers(rules.mo02_tiers, errors);
  if (rules.mo01) {
    const { win, draw, loss, draw_tolerance_bp } = rules.mo01;
    if (![win, draw, loss].every(isWhole)) {
      errors.push('mo01 values must be whole numbers ≥ 0');
    }
    if (!isWhole(draw_tolerance_bp) || draw_tolerance_bp > 10_000) {
      errors.push('mo01.draw_tolerance_bp must be 0–10000');
    }
  }
  if (rules.sv01 && (rules.sv01.length !== 5 || !rules.sv01.every(isWhole))) {
    errors.push('sv01 needs 5 whole values (1st..5th)');
  }
  if (rules.position_multiplier_pct) {
    const pct = rules.position_multiplier_pct;
    if (pct.length !== 5) {
      errors.push('position_multiplier_pct needs 5 values (1st..5th)');
    }
    pct.forEach((p, i) => {
      if (!isWhole(p) || p > 100) {
        errors.push(`position_multiplier_pct[${i}] must be 0–100 %`);
      }
    });
  }
  if (rules.training) {
    const t = rules.training;
    if (!isWhole(t.points_per_lxp) || t.points_per_lxp < 1) {
      errors.push('training.points_per_lxp must be ≥ 1');
    }
    if (!isWhole(t.daily_cap_lxp)) {
      errors.push('training.daily_cap_lxp must be ≥ 0');
    }
  }
  if (rules.club) {
    const c = rules.club;
    if (!c.prizes_rc.every(isWhole)) errors.push('club.prizes_rc must be ≥ 0');
    if (!isWhole(c.daily_cap_rc)) errors.push('club.daily_cap_rc must be ≥ 0');
    if (!isWhole(c.min_humans) || c.min_humans < 1) {
      errors.push('club.min_humans must be ≥ 1');
    }
  }
  return errors;
}
