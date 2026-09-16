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
 * Previous full rank toward Salik (higher PlayerRankNo enum).
 * Returns null when already at Salik — cannot demote below the floor.
 */
export function previousFullRank(rank: PlayerRankNo): PlayerRankNo | null {
  if (rank >= PlayerRankNo.SALIK) return null;
  return (rank + 1) as PlayerRankNo;
}

/**
 * Soft-land RankXP after a full-rank demote onto the destination rank.
 * Uses destination xpPerSubTier × softLandingPercent (default 75%).
 * Example: demote to Saqr III → floor(200 × 0.75) = 150.
 */
function softLandingXp(
  config: RankConfigConstants,
  rank: PlayerRankNo,
): number {
  const tier = getLadderTier(config, rank);
  return Math.floor(tier.xpPerSubTier * config.demotion.softLandingPercent);
}

/**
 * Spends filled RankXP bars into sub-tier / full-rank promotes while XP ≥ threshold.
 * Handles Salik→Saqr, I→II→III, III→next rank, and stops at Sultan X (XP can overflow).
 * Emits SUB_TIER_PROMOTE / FULL_RANK_PROMOTE and turns demotion shield on for full promotes.
 */
function promoteLoop(
  state: RankLadderSnapshot,
  config: RankConfigConstants,
  events: RankProgressionEvent[],
): void {
  // Safety: avoid infinite loops on bad config
  for (let i = 0; i < 32; i++) {
    const tier = getLadderTier(config, state.rank);
    const threshold = tier.xpPerSubTier;

    if (state.rankXp < threshold) break;

    // Sultan X: no further promote; keep XP for leaderboard (do not reset).
    if (state.rank === PlayerRankNo.SULTAN_X) {
      break;
    }

    // Salik single bar → full promote to Saqr I
    if (state.rank === PlayerRankNo.SALIK) {
      const overflow = state.rankXp - threshold;
      const toRank = nextFullRank(state.rank)!;
      events.push({
        type: RankProgressionEventType.FULL_RANK_PROMOTE,
        fromRank: state.rank,
        toRank,
        toSubTier: RankSubTier.I,
      });
      state.rank = toRank;
      state.subTier = RankSubTier.I;
      state.rankXp = overflow;
      state.demotionShieldActive = true;
      if (isHigherOrEqualPrestige(toRank, state.peakRankThisSeason)) {
        state.peakRankThisSeason = toRank;
      }
      continue;
    }

    // Sub-tiered ranks Saqr–Malik
    if (tier.subTierCount >= 3 && state.subTier < RankSubTier.III) {
      const overflow = state.rankXp - threshold;
      const from = state.subTier;
      const to = (state.subTier + 1) as RankSubTier;
      events.push({
        type: RankProgressionEventType.SUB_TIER_PROMOTE,
        rank: state.rank,
        fromSubTier: from,
        toSubTier: to,
      });
      state.subTier = to;
      state.rankXp = overflow;
      continue;
    }

    // III filled → next full rank (or Sultan X)
    if (state.subTier === RankSubTier.III) {
      const overflow = state.rankXp - threshold;
      const toRank = nextFullRank(state.rank);
      if (!toRank) break;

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
      state.rankXp = overflow;
      state.demotionShieldActive = true;
      if (isHigherOrEqualPrestige(toRank, state.peakRankThisSeason)) {
        state.peakRankThisSeason = toRank;
      }
      continue;
    }

    break;
  }
}

/**
 * Resolves negative RankXP into demotion / shield absorb (mutates state + events).
 * Order: Salik floor → sub-tier demote → shield absorb → Saqr→Salik landing →
 * Sultan floor (no Malik demote) → Fursan–Malik soft-land on previous III.
 */
function applyDemotion(
  state: RankLadderSnapshot,
  config: RankConfigConstants,
  events: RankProgressionEvent[],
): void {
  // Salik floor
  if (state.rank === PlayerRankNo.SALIK) {
    state.rankXp = 0;
    state.subTier = RankSubTier.NONE;
    return;
  }

  // Intra-rank: II or III → previous sub-tier with overflow carry
  if (state.subTier === RankSubTier.II || state.subTier === RankSubTier.III) {
    const tier = getLadderTier(config, state.rank);
    const overflow = state.rankXp; // negative
    const from = state.subTier;
    const to = (state.subTier - 1) as RankSubTier;
    const newXp = tier.xpPerSubTier + overflow;
    state.subTier = to;
    state.rankXp = Math.max(0, newXp);
    events.push({
      type: RankProgressionEventType.SUB_TIER_DEMOTE,
      rank: state.rank,
      fromSubTier: from,
      toSubTier: to,
      rankXp: state.rankXp,
    });
    // If still negative after demote (huge loss), recurse
    if (state.rankXp === 0 && newXp < 0) {
      // carried past previous sub-tier floor — continue demotion with remaining debt
      state.rankXp = newXp;
      applyDemotion(state, config, events);
    }
    return;
  }

  // Sub-tier I or NONE (Sultan X) with negative XP
  if (state.demotionShieldActive) {
    state.rankXp = 0;
    state.demotionShieldActive = false;
    events.push({
      type: RankProgressionEventType.SHIELD_ABSORB,
      rank: state.rank,
      subTier: state.subTier,
    });
    return;
  }

  // Saqr I → Salik at salikLandingXp
  if (state.rank === PlayerRankNo.SAQR) {
    events.push({
      type: RankProgressionEventType.FULL_RANK_DEMOTE,
      fromRank: PlayerRankNo.SAQR,
      toRank: PlayerRankNo.SALIK,
      toSubTier: RankSubTier.NONE,
      rankXp: config.demotion.salikLandingXp,
    });
    state.rank = PlayerRankNo.SALIK;
    state.subTier = RankSubTier.NONE;
    state.rankXp = config.demotion.salikLandingXp;
    return;
  }

  // Sultan X with no shield: PDF says decay-only for inactivity, not classic demotion.
  // Match losses that drive XP < 0 at Sultan X: floor at 0 (cannot demote to Malik from match XP alone).
  if (state.rank === PlayerRankNo.SULTAN_X) {
    state.rankXp = 0;
    state.subTier = RankSubTier.NONE;
    return;
  }

  // Fursan–Malik at I → previous rank III @ 75%
  const toRank = previousFullRank(state.rank);
  if (!toRank) {
    state.rankXp = 0;
    return;
  }

  const landing = softLandingXp(config, toRank);
  events.push({
    type: RankProgressionEventType.FULL_RANK_DEMOTE,
    fromRank: state.rank,
    toRank,
    toSubTier: RankSubTier.III,
    rankXp: landing,
  });
  state.rank = toRank;
  state.subTier = RankSubTier.III;
  state.rankXp = landing;
}

/**
 * Apply a RankXP delta to ladder state (promote / demote / shield).
 * Pure — no DB. Positive XP runs promoteLoop; negative XP runs applyDemotion.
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
    promoteLoop(state, config, events);
  } else {
    applyDemotion(state, config, events);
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
 * (Salik / Sultan / shield absorb). Demotions consume the full calculated loss.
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
  // Floored / shield: only subtract XP that actually left the bar.
  if (calculatedDelta < barDelta) return barDelta;
  return calculatedDelta;
}
