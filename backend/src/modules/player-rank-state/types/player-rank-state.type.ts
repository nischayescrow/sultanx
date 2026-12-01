import { MongoEntity } from '@/types/common.type';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  PlayerRankState,
  RankSubTier,
} from '../schemas/player-rank-state.schema';

export type PlayerRankStateDoc = MongoEntity<PlayerRankState>;

export type PlayerRankStatePatch = Partial<{
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
  demotionShieldActive: boolean;
  duelWinStreak: number;
  lastRankedMatchAt: Date | null;
  lastDecayAt: Date | null;
  placementRemaining: number;
  peakRankThisSeason: PlayerRankNo;
  seasonEndReveal: {
    fromSeasonId: number;
    endRank: PlayerRankNo;
    shownAt: Date | null;
  } | null;
}>;

/** Lower PlayerRankNo = higher prestige (SULTAN_X=1 … SALIK=6). */
export function isHigherOrEqualPrestige(
  candidate: PlayerRankNo,
  currentPeak: PlayerRankNo,
): boolean {
  return candidate <= currentPeak;
}

export function isHigherPrestige(
  candidate: PlayerRankNo,
  currentPeak: PlayerRankNo,
): boolean {
  return candidate < currentPeak;
}

export function defaultSubTierForRank(rank: PlayerRankNo): RankSubTier {
  if (rank === PlayerRankNo.SALIK || rank === PlayerRankNo.SULTAN_X) {
    return RankSubTier.NONE;
  }
  return RankSubTier.I;
}
