import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import type { RankLadderTierConfig } from '@/modules/rank-config/schemas/rank-config.schema';
import { seasonLadderRxp } from '@/modules/crew-season-score/crew-score';
import { RankSubTier } from './schemas/player-rank-state.schema';

/** A place on the season ladder. */
export type LadderPlace = {
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
};

/**
 * One match taken off a season's ladder (BF69, Anti-Cheat #12), kept on the
 * rank row: it makes the take-back happen once, and a retry reads the amounts
 * from here.
 */
export type RankReversal = {
  matchId: string;
  /** RXP the match really moved on the ladder: + a gain, − a loss. */
  paid: number;
  /** RXP taken back: + taken, − given back (a voided loss). */
  taken: number;
  /** The full rank this take-back could not go below. */
  floorRank: PlayerRankNo;
  from: LadderPlace;
  to: LadderPlace;
  /** When the match paid its RXP (orders the voided matches of a season). */
  paidAt: Date;
  at: Date;
};

/**
 * RXP a late correction added to one match (BF73, Rank Algorithm #29), kept on
 * the rank row: it is added once, and a later void of the same match takes it
 * back with the rest.
 */
export type RankCorrection = {
  matchId: string;
  /** RXP really added (a full rank-up drops the excess, #17). */
  added: number;
  /**
   * BF84: the RXP the correction owed (before #17 dropped any excess). Absent
   * on corrections made before BF84: `added` stands in for it.
   */
  owed?: number;
  /**
   * BF84: when the corrected match paid its RXP (orders it among the season's
   * matches for the floor of a later void). Absent before BF84.
   */
  paidAt?: Date;
  from: LadderPlace;
  to: LadderPlace;
  at: Date;
};

type Ladder = readonly RankLadderTierConfig[];

const stepsOf = (tier: RankLadderTierConfig) =>
  tier.subTierCount >= 3 ? tier.subTierCount : 1;

const entryOf = (rank: PlayerRankNo): LadderPlace => ({
  rank,
  subTier:
    rank === PlayerRankNo.SALIK || rank === PlayerRankNo.SULTAN_X
      ? RankSubTier.NONE
      : RankSubTier.I,
  rankXp: 0,
});

/** The higher rank of two (a lower PlayerRankNo is a higher rank). */
const higherRank = (a: PlayerRankNo, b: PlayerRankNo): PlayerRankNo =>
  a < b ? a : b;

/** Ladder total of a place: every step below it + the RXP inside it. */
export const ladderTotal = (place: LadderPlace, ladder: Ladder): number =>
  seasonLadderRxp(place, ladder);

/** The place a ladder total stands for (the inverse of `ladderTotal`). */
export function ladderPlaceAt(total: number, ladder: Ladder): LadderPlace {
  let left = Math.max(0, total);
  for (
    let rank = Number(PlayerRankNo.SALIK);
    rank > Number(PlayerRankNo.SULTAN_X);
    rank -= 1
  ) {
    const tier = ladder.find((t) => Number(t.rank) === rank);
    if (!tier) throw new Error(`Missing ladder config for rank ${rank}`);
    const span = stepsOf(tier) * tier.xpPerSubTier;
    if (left >= span) {
      left -= span;
      continue;
    }
    if (tier.subTierCount < 3) {
      return { rank, subTier: RankSubTier.NONE, rankXp: left };
    }
    const step = Math.floor(left / tier.xpPerSubTier);
    return {
      rank,
      subTier: step + 1,
      rankXp: left - step * tier.xpPerSubTier,
    };
  }
  return { ...entryOf(PlayerRankNo.SULTAN_X), rankXp: left };
}

/**
 * RXP on top of a place: it fills sub-tiers with carry, so a Captain ends
 * where the match would have left them, and goes at most one full rank up,
 * which starts at 0 (Rank Algorithm #17).
 */
const raisedTotal = (
  current: LadderPlace,
  add: number,
  ladder: Ladder,
): number => {
  const total = ladderTotal(current, ladder) + add;
  if (current.rank <= PlayerRankNo.SULTAN_X) return total;
  const next = current.rank - 1;
  return Math.min(total, ladderTotal(entryOf(next), ladder));
};

/** Adds the RXP a late correction owes to the Captain's place (BF73). */
export function correctRankMatch(input: {
  current: LadderPlace;
  add: number;
  ladder: Ladder;
}): { to: LadderPlace; added: number } {
  const { current, add, ladder } = input;
  const now = ladderTotal(current, ladder);
  const target = raisedTotal(current, Math.max(0, add), ladder);
  return {
    to: target === now ? { ...current } : ladderPlaceAt(target, ladder),
    added: target - now,
  };
}

/**
 * Takes one paid match off the ladder as if it never happened (BF69,
 * Anti-Cheat #12):
 * - A gain is subtracted as it was really paid (a promotion drops the excess,
 *   so that is the ladder movement, not the calculated RXP). Rank and sub-tier
 *   may drop, but not below the full rank the Captain had before this match
 *   (Rank Algorithm #11: no demotion between full ranks), so never below 0.
 *   That place is the one stored when this match paid, moved by what changed
 *   earlier matches of the season after that: a void takes its RXP off, and
 *   a correction (BF73, #29) adds its RXP, so a rank-up it gives counts for
 *   the floor (BF84).
 * - A loss is given back; at most one full rank up, which starts at 0 (#17).
 */
export function reverseRankMatch(input: {
  current: LadderPlace;
  before: LadderPlace;
  after: LadderPlace;
  /** RXP a late correction added to this match (BF73). */
  corrected?: number;
  /**
   * Reversals of this season's matches that paid before this one, made after
   * this one paid (an older one is already in `before`).
   */
  earlier: readonly Pick<RankReversal, 'taken' | 'floorRank'>[];
  /**
   * BF84: corrections of this season's matches that paid before this one,
   * made after this one paid (an older one is already in `before`).
   */
  earlierCorrections?: readonly Pick<RankCorrection, 'added' | 'owed'>[];
  ladder: Ladder;
}): { to: LadderPlace; paid: number; taken: number; floorRank: PlayerRankNo } {
  const { current, before, after, earlier, ladder } = input;
  const corrections = input.earlierCorrections ?? [];
  const start = ladderTotal(before, ladder);
  const paid = ladderTotal(after, ladder) - start + (input.corrected ?? 0);
  const now = ladderTotal(current, ladder);

  // The place before this match as if the earlier corrections had come
  // first: each adds what it owed, at most one full rank up (#17).
  const correctedStart = corrections.reduce(
    (total, c) =>
      raisedTotal(
        ladderPlaceAt(total, ladder),
        Math.max(0, c.owed ?? c.added),
        ladder,
      ),
    start,
  );
  const floorRank =
    earlier.length === 0 && corrections.length === 0
      ? before.rank
      : earlier.reduce(
          (floor, r) => higherRank(floor, r.floorRank),
          ladderPlaceAt(
            correctedStart - earlier.reduce((sum, r) => sum + r.taken, 0),
            ladder,
          ).rank,
        );

  let target = now - paid;
  if (paid > 0) {
    const floor = ladderTotal(entryOf(floorRank), ladder);
    target = Math.min(now, Math.max(target, floor));
  } else if (paid < 0) {
    target = raisedTotal(current, -paid, ladder);
  }
  const to = target === now ? { ...current } : ladderPlaceAt(target, ladder);
  return { to, paid, taken: now - target, floorRank };
}
