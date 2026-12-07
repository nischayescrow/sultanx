import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankLadderTierConfig } from '@/modules/rank-config/schemas/rank-config.schema';
import { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';
import { RankSubTier } from './schemas/player-rank-state.schema';
import {
  defaultSubTierForRank,
  isHigherOrEqualPrestige,
} from './types/player-rank-state.type';

/** Mutable ladder snapshot used by the pure engine. */
export type RankLadderSnapshot = {
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
  demotionShieldActive: boolean;
  duelWinStreak: number;
  peakRankThisSeason: PlayerRankNo;
  lastRankedMatchAt: Date | null;
};

export enum RankProgressionEventType {
  SUB_TIER_PROMOTE = 'SUB_TIER_PROMOTE',
  FULL_RANK_PROMOTE = 'FULL_RANK_PROMOTE',
  SUB_TIER_DEMOTE = 'SUB_TIER_DEMOTE',
  FULL_RANK_DEMOTE = 'FULL_RANK_DEMOTE',
  SHIELD_ABSORB = 'SHIELD_ABSORB',
}

export type RankProgressionEvent =
  | {
      type: RankProgressionEventType.SUB_TIER_PROMOTE;
      rank: PlayerRankNo;
      fromSubTier: RankSubTier;
      toSubTier: RankSubTier;
    }
  | {
      type: RankProgressionEventType.FULL_RANK_PROMOTE;
      fromRank: PlayerRankNo;
      toRank: PlayerRankNo;
      toSubTier: RankSubTier;
    }
  | {
      type: RankProgressionEventType.SUB_TIER_DEMOTE;
      rank: PlayerRankNo;
      fromSubTier: RankSubTier;
      toSubTier: RankSubTier;
      rankXp: number;
    }
  | {
      type: RankProgressionEventType.FULL_RANK_DEMOTE;
      fromRank: PlayerRankNo;
      toRank: PlayerRankNo;
      toSubTier: RankSubTier;
      rankXp: number;
    }
  | {
      type: RankProgressionEventType.SHIELD_ABSORB;
      rank: PlayerRankNo;
      subTier: RankSubTier;
    };

export type RankProgressionResult = {
  state: RankLadderSnapshot;
  events: RankProgressionEvent[];
  rankXpDelta: number;
};

export type ApplyRankXpOptions = {
  /** When set, updates duelWinStreak (Drift Duel only). */
  duelWinStreakAfterMatch?: number;
  /** Touch lastRankedMatchAt (default true). */
  touchLastRankedMatchAt?: boolean;
  now?: Date;
};

/**
 * Returns the full ladder tier list from active rank config.
 * Thin accessor so promote/demote helpers always read from the same source.
 */
function ladderTier(config: RankConfigConstants): RankLadderTierConfig[] {
  return config.ladder ?? [];
}

/**
 * Looks up ladder rules (subTierCount, xpPerSubTier) for one full rank.
 * Throws if config is missing that rank — bad seed/config must fail loudly.
 */
export function getLadderTier(
  config: RankConfigConstants,
  rank: PlayerRankNo,
): RankLadderTierConfig {
  const tier = ladderTier(config).find((t) => t.rank === rank);
  if (!tier) {
    throw new Error(`Missing ladder config for rank ${rank}`);
  }

  return tier;
}

/**
 * Next full rank toward Sultan X (lower PlayerRankNo enum).
 * Returns null when already at Sultan X — no further full-rank promote.
 */
export function nextFullRank(rank: PlayerRankNo): PlayerRankNo | null {
  if (rank <= PlayerRankNo.SULTAN_X) return null;
  return (rank - 1) as PlayerRankNo;
}

/**
 * Rank_Algorithm Formulas #17 (gain): C + X ≥ E → C = E. The next sub-tier
 * (or full rank) starts at 0 RXP and the excess is not carried, so one match
 * promotes at most one step. Sultan X has no next step and keeps its RXP.
 * Emits SUB_TIER_PROMOTE or FULL_RANK_PROMOTE.
 */
function promoteWithoutCarry(
  state: RankLadderSnapshot,
  config: RankConfigConstants,
  events: RankProgressionEvent[],
): void {
  const tier = getLadderTier(config, state.rank);
  if (state.rank === PlayerRankNo.SULTAN_X) return;
  if (state.rankXp < tier.xpPerSubTier) return;

  // Saqr–Malik I → II → III
  if (tier.subTierCount >= 3 && state.subTier < RankSubTier.III) {
    const from = state.subTier;
    const to = state.subTier + 1;
    events.push({
      type: RankProgressionEventType.SUB_TIER_PROMOTE,
      rank: state.rank,
      fromSubTier: from,
      toSubTier: to,
    });
    state.subTier = to;
    state.rankXp = 0;
    return;
  }

  // Salik, or III filled → next full rank (sub-tier I, or Sultan X)
  const toRank = nextFullRank(state.rank);
  if (!toRank) return;
  const toSubTier =
    toRank === PlayerRankNo.SULTAN_X ? RankSubTier.NONE : RankSubTier.I;
  events.push({
    type: RankProgressionEventType.FULL_RANK_PROMOTE,
    fromRank: state.rank,
    toRank,
    toSubTier,
  });
  state.rank = toRank;
  state.subTier = toSubTier;
  state.rankXp = 0;
  if (isHigherOrEqualPrestige(toRank, state.peakRankThisSeason)) {
    state.peakRankThisSeason = toRank;
  }
}

/**
 * Rank_Algorithm Formulas #18 (loss): C = MAX(C + X, F), F = entry of the
 * current full rank (its sub-tier I at 0). Within the rank the sub-tier drops
 * with the overflow carried (RA rule 10: Saqr II at 50, −80 → Saqr I at 470).
 * No demotion between full ranks, no shield (RA rules 11–14).
 * Emits SUB_TIER_DEMOTE per sub-tier dropped.
 */
function applyLossWithFloor(
  state: RankLadderSnapshot,
  config: RankConfigConstants,
  events: RankProgressionEvent[],
): void {
  const tier = getLadderTier(config, state.rank);
  while (
    state.rankXp < 0 &&
    (state.subTier === RankSubTier.II || state.subTier === RankSubTier.III)
  ) {
    const from = state.subTier;
    const to = state.subTier - 1;
    state.subTier = to;
    state.rankXp += tier.xpPerSubTier;
    events.push({
      type: RankProgressionEventType.SUB_TIER_DEMOTE,
      rank: state.rank,
      fromSubTier: from,
      toSubTier: to,
      rankXp: Math.max(0, state.rankXp),
    });
  }
  // Floor F: sub-tier I (or a single-tier rank) never goes below 0.
  if (state.rankXp < 0) state.rankXp = 0;
}

/**
 * Apply a RankXP delta to ladder state (Rank_Algorithm Formulas #17–19).
 * Pure — no DB. A gain promotes at most one step without carry; a loss is
 * floored at the current full rank's entry. No decay here (#19).
 * Also updates streak / lastRankedMatchAt options and normalizes Salik/Sultan subTier.
 */
export function applyRankXpDelta(
  current: RankLadderSnapshot,
  rankXpDelta: number,
  config: RankConfigConstants,
  options: ApplyRankXpOptions = {},
): RankProgressionResult {
  const state: RankLadderSnapshot = {
    ...current,
    lastRankedMatchAt:
      options.touchLastRankedMatchAt === false
        ? current.lastRankedMatchAt
        : (options.now ?? new Date()),
  };

  if (options.duelWinStreakAfterMatch !== undefined) {
    state.duelWinStreak = Math.max(0, options.duelWinStreakAfterMatch);
  }

  const events: RankProgressionEvent[] = [];
  state.rankXp = state.rankXp + rankXpDelta;

  if (state.rankXp >= 0) {
    promoteWithoutCarry(state, config, events);
  } else {
    applyLossWithFloor(state, config, events);
  }

  // Never persist negative XP
  if (state.rankXp < 0) {
    state.rankXp = 0;
  }

  // Normalize subTier for Salik / Sultan X
  if (
    state.rank === PlayerRankNo.SALIK ||
    state.rank === PlayerRankNo.SULTAN_X
  ) {
    state.subTier = RankSubTier.NONE;
  } else if (state.subTier === RankSubTier.NONE) {
    state.subTier = defaultSubTierForRank(state.rank);
  }

  return { state, events, rankXpDelta };
}

/**
 * RankXP to apply on daily/weekly/season boards after a ladder apply.
 * Match formula delta can be steeper than the bar when RankXP floors at 0
 * (the full-rank floor). Sub-tier demotions consume the full calculated loss.
 *
 * Example: bar 8 + calc −30 → board −8 (not −30).
 */
export function effectiveBoardRankXpDelta(params: {
  previousRankXp: number;
  currentRankXp: number;
  calculatedDelta: number;
  events: RankProgressionEvent[];
}): number {
  const { previousRankXp, currentRankXp, calculatedDelta, events } = params;
  if (calculatedDelta >= 0) return calculatedDelta;

  const demoted = events.some(
    (e) =>
      e.type === RankProgressionEventType.SUB_TIER_DEMOTE ||
      e.type === RankProgressionEventType.FULL_RANK_DEMOTE,
  );
  if (demoted) return calculatedDelta;

  const barDelta = currentRankXp - previousRankXp;
  // Floored: only subtract XP that actually left the bar.
  if (calculatedDelta < barDelta) return barDelta;
  return calculatedDelta;
}
