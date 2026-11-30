import { RANK_DEFAULTS } from '../config/keys/rank.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import {
  carrySeasonState,
  mround5,
  softResetLanding,
  softResetXpTable,
  subTierSizesOf,
} from './season-rank-reset';

const table = RANK_DEFAULTS.soft_reset;

describe('season soft reset (Rank Algorithm #21 / #22 / #27, BF21)', () => {
  it('#22 MROUND to 5: halves round up (Malik 562.5 → 565, not 563)', () => {
    expect(mround5(562.5)).toBe(565);
    expect(mround5(0.75 * 750)).toBe(565);
    expect(mround5(562.4)).toBe(560);
    expect(mround5(375)).toBe(375);
    expect(mround5(0)).toBe(0);
  });

  it.each([
    [PlayerRankNo.SULTAN_X, PlayerRankNo.AMEER, RankSubTier.III, 750],
    [PlayerRankNo.MALIK, PlayerRankNo.FURSAN, RankSubTier.III, 565],
    [PlayerRankNo.AMEER, PlayerRankNo.SAQR, RankSubTier.III, 375],
    [PlayerRankNo.FURSAN, PlayerRankNo.SAQR, RankSubTier.II, 250],
    [PlayerRankNo.SAQR, PlayerRankNo.SAQR, RankSubTier.I, 125],
    [PlayerRankNo.SALIK, PlayerRankNo.SALIK, RankSubTier.NONE, 0],
  ])('#21 table: rank %s → %s sub-tier %s at %s RXP', (end, rank, sub, xp) => {
    expect(softResetLanding(end, table)).toEqual({
      rank,
      subTier: sub,
      rankXp: xp,
    });
  });

  it('follows the admin-edited table (ADM-43: carry % only, NEW-10)', () => {
    // Ameer sub-tier 1,000 x 10 % = 100.
    const edited = {
      ...table,
      malik: { rank: 'ameer' as const, sub_tier: 1, carry_pct: 10 },
    };
    expect(softResetLanding(PlayerRankNo.MALIK, edited)).toEqual({
      rank: PlayerRankNo.AMEER,
      subTier: RankSubTier.I,
      rankXp: 100,
    });
  });

  it('NEW-10: RXP follows the active ladder sub-tier size', () => {
    const sizes = subTierSizesOf([
      { rank: PlayerRankNo.FURSAN, xpPerSubTier: 800 },
    ]);
    // Malik -> Fursan III at 75 % of 800 = 600; other ranks keep launch sizes.
    expect(softResetLanding(PlayerRankNo.MALIK, table, sizes).rankXp).toBe(600);
    expect(softResetLanding(PlayerRankNo.AMEER, table, sizes).rankXp).toBe(375);
    expect(softResetXpTable(table)).toEqual({
      sultan_x: 750,
      malik: 565,
      ameer: 375,
      fursan: 250,
      saqr: 125,
      salik: 0,
    });
  });

  it('carries from the rank at season end, no placement, fresh season fields', () => {
    const carried = carrySeasonState(
      {
        seasonId: 1,
        rank: PlayerRankNo.MALIK,
        peakRankThisSeason: PlayerRankNo.MALIK,
      },
      2,
      table,
    );
    expect(carried).toEqual({
      rank: PlayerRankNo.FURSAN,
      subTier: RankSubTier.III,
      rankXp: 565,
      peakRankThisSeason: PlayerRankNo.FURSAN,
      demotionShieldActive: false,
      duelWinStreak: 0,
      lastRankedMatchAt: null,
      lastDecayAt: null,
      placementRemaining: 0,
      seasonEndReveal: {
        fromSeasonId: 1,
        endRank: PlayerRankNo.MALIK,
        shownAt: null,
      },
    });
  });

  it('falls back to the current rank when no peak is stored', () => {
    const carried = carrySeasonState(
      { seasonId: 1, rank: PlayerRankNo.AMEER, peakRankThisSeason: null },
      2,
      table,
    );
    expect(carried.rank).toBe(PlayerRankNo.SAQR);
    expect(carried.rankXp).toBe(375);
  });

  it('a skipped season resets once per boundary (Sultan X → Ameer → Saqr III)', () => {
    const carried = carrySeasonState(
      {
        seasonId: 1,
        rank: PlayerRankNo.SULTAN_X,
        peakRankThisSeason: PlayerRankNo.SULTAN_X,
      },
      3,
      table,
    );
    expect(carried).toEqual(
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.III,
        rankXp: 375,
        seasonEndReveal: {
          fromSeasonId: 2,
          endRank: PlayerRankNo.AMEER,
          shownAt: null,
        },
      }),
    );
  });

  it('goes forward only', () => {
    expect(() =>
      carrySeasonState({ seasonId: 2, rank: PlayerRankNo.SAQR }, 2, table),
    ).toThrow(/forward only/);
  });
});
