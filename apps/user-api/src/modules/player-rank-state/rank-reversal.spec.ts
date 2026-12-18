import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { applyRankXpDelta } from './rank-progression.engine';
import {
  correctRankMatch,
  ladderPlaceAt,
  ladderTotal,
  reverseRankMatch,
  type LadderPlace,
} from './rank-reversal';
import type { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';

const { SALIK, SAQR, FURSAN, AMEER, MALIK, SULTAN_X } = PlayerRankNo;
/** Rank Algorithm ladder: 200 · 3 × 500 · 3 × 750 · 3 × 1,000 · 3 × 2,000. */
const LADDER = [
  { rank: SALIK, subTierCount: 0, xpPerSubTier: 200 },
  { rank: SAQR, subTierCount: 3, xpPerSubTier: 500 },
  { rank: FURSAN, subTierCount: 3, xpPerSubTier: 750 },
  { rank: AMEER, subTierCount: 3, xpPerSubTier: 1000 },
  { rank: MALIK, subTierCount: 3, xpPerSubTier: 2000 },
  { rank: SULTAN_X, subTierCount: 0, xpPerSubTier: 0 },
];
const at = (
  rank: PlayerRankNo,
  subTier: number,
  rankXp: number,
): LadderPlace => ({ rank, subTier, rankXp });

/** A match settled by the real rank engine. */
const play = (from: LadderPlace, rxp: number): LadderPlace => {
  const { state } = applyRankXpDelta(
    {
      ...from,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: from.rank,
      lastRankedMatchAt: null,
    },
    rxp,
    { ladder: LADDER } as unknown as RankConfigConstants,
  );
  return at(state.rank, state.subTier, state.rankXp);
};
const reverse = (
  current: LadderPlace,
  before: LadderPlace,
  after: LadderPlace,
  earlier: { taken: number; floorRank: PlayerRankNo }[] = [],
) => reverseRankMatch({ current, before, after, earlier, ladder: LADDER });

describe('rank reversal (BF69, Anti-Cheat #12)', () => {
  it('ladder total and place are each other’s inverse', () => {
    const places = [
      at(SALIK, 0, 0),
      at(SALIK, 0, 199),
      at(SAQR, 1, 0),
      at(SAQR, 3, 499),
      at(FURSAN, 2, 10),
      at(AMEER, 1, 0),
      at(MALIK, 3, 1999),
      at(SULTAN_X, 0, 0),
      at(SULTAN_X, 0, 4321),
    ];
    for (const p of places)
      expect(ladderPlaceAt(ladderTotal(p, LADDER), LADDER)).toEqual(p);
    expect(ladderTotal(at(AMEER, 1, 0), LADDER)).toBe(3950);
    expect(ladderTotal(at(SULTAN_X, 0, 0), LADDER)).toBe(12_950);
  });

  it('a gain inside a sub-tier is subtracted', () => {
    const before = at(SAQR, 2, 100);
    const after = play(before, 40);
    expect(reverse(after, before, after)).toEqual({
      to: before,
      paid: 40,
      taken: 40,
      floorRank: SAQR,
    });
  });

  it('a sub-tier promotion is undone with what it really paid, not the dropped excess', () => {
    const before = at(SAQR, 1, 480);
    const after = play(before, 45); // 480 + 45 ≥ 500 → Saqr II at 0
    expect(after).toEqual(at(SAQR, 2, 0));
    expect(reverse(after, before, after)).toMatchObject({
      to: before,
      paid: 20,
      taken: 20,
    });
  });

  it('a full-rank promotion is undone: the rank drops back', () => {
    const before = at(FURSAN, 3, 730);
    const after = play(before, 45);
    expect(after).toEqual(at(AMEER, 1, 0));
    expect(reverse(after, before, after).to).toEqual(before);
  });

  it('later matches stay: only this match’s RXP goes, and the rank follows from what is left', () => {
    const before = at(FURSAN, 3, 730);
    const after = play(before, 45); // Ameer I 0, paid 20
    const later = play(after, 30); // Ameer I 30
    expect(reverse(later, before, after).to).toEqual(at(AMEER, 1, 10));
    const little = play(after, 12); // Ameer I 12
    expect(reverse(little, before, after).to).toEqual(at(FURSAN, 3, 742));
  });

  it('never below 0: a new Captain’s first match', () => {
    const before = at(SALIK, 0, 0);
    const after = play(before, 40);
    const lost = play(after, -35); // 5 left
    expect(reverse(lost, before, after)).toEqual({
      to: at(SALIK, 0, 0),
      paid: 40,
      taken: 5,
      floorRank: SALIK,
    });
  });

  it('never below the full rank held before the match (no demotion between ranks)', () => {
    const before = at(AMEER, 1, 10); // reached Ameer in an earlier, clean match
    const after = play(before, 30);
    const lost = play(after, -35); // Ameer I 5
    expect(reverse(lost, before, after)).toMatchObject({
      to: at(AMEER, 1, 0),
      paid: 30,
      taken: 5,
    });
  });

  it('a second void: the rank an earlier voided match had given is no floor any more', () => {
    const start = at(FURSAN, 3, 730);
    const afterX = play(start, 45); // X: Ameer I 0, paid 20
    const afterM = play(afterX, 30); // M: Ameer I 30
    // X voided first
    const x = reverse(afterM, start, afterX);
    expect(x.to).toEqual(at(AMEER, 1, 10));
    // then M: 30 off, and Ameer came only from X
    const m = reverse(x.to, afterX, afterM, [x]);
    expect(m.floorRank).toBe(FURSAN);
    expect(m.to).toEqual(start);
    // the other order ends in the same place
    const m2 = reverse(afterM, afterX, afterM);
    expect(m2.to).toEqual(afterX);
    expect(reverse(m2.to, start, afterX).to).toEqual(start);
  });

  it('a second void never goes below the rank the season was started in', () => {
    const start = at(FURSAN, 1, 0);
    const x = play(start, 30);
    const y = play(x, -40); // floored: Fursan I 0
    const m = play(y, 20);
    const voidX = reverse(m, start, x);
    expect(voidX).toMatchObject({ to: at(FURSAN, 1, 0), taken: 20 });
    const voidM = reverse(voidX.to, y, m, [voidX]);
    expect(voidM.to).toEqual(at(FURSAN, 1, 0));
  });

  it('a voided loss is given back, with the sub-tier it had cost', () => {
    const before = at(SAQR, 2, 50);
    const after = play(before, -80); // Saqr I 470
    expect(after).toEqual(at(SAQR, 1, 470));
    expect(reverse(after, before, after)).toMatchObject({
      to: before,
      paid: -80,
      taken: -80,
    });
  });

  it('a loss the rank floor absorbed gives back only what it took', () => {
    const before = at(FURSAN, 1, 8);
    const after = play(before, -30);
    expect(reverse(after, before, after)).toMatchObject({
      to: before,
      taken: -8,
    });
  });

  it('a loss given back lifts at most one full rank, which starts at 0', () => {
    const before = at(FURSAN, 3, 740);
    const after = play(before, -40);
    const later = play(after, 45); // 745
    expect(reverse(later, before, after)).toMatchObject({
      to: at(AMEER, 1, 0),
      taken: -5,
    });
  });

  it('a match that moved nothing changes nothing', () => {
    const p = at(FURSAN, 1, 0);
    expect(reverse(p, p, p)).toEqual({
      to: p,
      paid: 0,
      taken: 0,
      floorRank: FURSAN,
    });
  });
});

describe('correctRankMatch: RXP a late correction adds (BF73)', () => {
  const correct = (current: LadderPlace, add: number) =>
    correctRankMatch({ current, add, ladder: LADDER });

  it('fills sub-tiers with carry: the Captain ends where the win would have left them', () => {
    expect(correct(at(FURSAN, 1, 100), 68)).toEqual({
      to: at(FURSAN, 1, 168),
      added: 68,
    });
    expect(correct(at(FURSAN, 1, 730), 68)).toEqual({
      to: at(FURSAN, 2, 48),
      added: 68,
    });
  });

  it('a full rank-up starts at 0; only what fits is added', () => {
    expect(correct(at(FURSAN, 3, 719), 68)).toEqual({
      to: at(AMEER, 1, 0),
      added: 31,
    });
  });

  it('Sultan X keeps all of it; nothing to add moves nothing', () => {
    expect(correct(at(SULTAN_X, 1, 400), 68)).toMatchObject({
      to: { rank: SULTAN_X, rankXp: 468 },
      added: 68,
    });
    expect(correct(at(FURSAN, 2, 10), 0)).toEqual({
      to: at(FURSAN, 2, 10),
      added: 0,
    });
  });

  it('a later void takes the loss and its correction back: as if never played', () => {
    const before = at(FURSAN, 1, 100);
    const after = play(before, -21);
    const { to, added } = correct(after, 68);
    const undone = reverseRankMatch({
      current: to,
      before,
      after,
      corrected: added,
      earlier: [],
      ladder: LADDER,
    });
    expect(undone.to).toEqual(before);
    expect(undone.taken).toBe(47);
  });
});

describe('reverseRankMatch: a correction of an earlier match and the floor (BF84)', () => {
  it('a rank-up the correction gave counts for the floor of the next match’s void', () => {
    const start = at(SAQR, 3, 480);
    const afterX = play(start, -8); // X lost: Saqr III 472
    const afterY = play(afterX, 25); // Y won: Saqr III 497
    const fixed = correctRankMatch({
      current: afterY,
      add: 38,
      ladder: LADDER,
    });
    expect(fixed).toEqual({ to: at(FURSAN, 1, 0), added: 3 });

    const input = {
      current: fixed.to,
      before: afterX,
      after: afterY,
      earlier: [],
      ladder: LADDER,
    };
    // Before BF84: back to Saqr, though Fursan came from X, not from Y.
    expect(reverseRankMatch(input).to).toEqual(at(SAQR, 3, 475));
    expect(
      reverseRankMatch({
        ...input,
        earlierCorrections: [{ added: fixed.added, owed: 38 }],
      }),
    ).toEqual({ to: at(FURSAN, 1, 0), paid: 25, taken: 0, floorRank: FURSAN });
  });

  it('a rank-up that needed the voided match’s RXP is no floor', () => {
    const afterX = play(at(SAQR, 3, 450), -8); // 442
    const afterY = play(afterX, 50); // 492
    const fixed = correctRankMatch({
      current: afterY,
      add: 38,
      ladder: LADDER,
    });
    expect(fixed.to).toEqual(at(FURSAN, 1, 0));
    // As a win from the start X ends at 480: still Saqr without Y.
    const undone = reverseRankMatch({
      current: fixed.to,
      before: afterX,
      after: afterY,
      earlier: [],
      earlierCorrections: [{ added: fixed.added, owed: 38 }],
      ladder: LADDER,
    });
    expect(undone.floorRank).toBe(SAQR);
    expect(undone.to.rank).toBe(SAQR);
  });
});
