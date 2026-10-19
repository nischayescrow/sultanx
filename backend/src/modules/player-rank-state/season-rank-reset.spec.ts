import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import {
  DEFAULT_PLACEMENT_MATCH_COUNT,
  mapPeakRankToSoftReset,
  nextPlacementRemaining,
  SOFT_RESET_BY_PEAK,
} from './season-rank-reset';

describe('season-rank-reset mapping', () => {
  const config = buildDefaultRankConfigPayload();

  it('maps PDF peak → compressed start with placement remaining', () => {
    expect(mapPeakRankToSoftReset(PlayerRankNo.SULTAN_X, config)).toEqual(
      expect.objectContaining({
        rank: PlayerRankNo.AMEER,
        subTier: RankSubTier.III,
        rankXp: 300,
        placementRemaining: DEFAULT_PLACEMENT_MATCH_COUNT,
      }),
    );
    expect(mapPeakRankToSoftReset(PlayerRankNo.MALIK, config).rankXp).toBe(225);
    expect(mapPeakRankToSoftReset(PlayerRankNo.AMEER, config).rankXp).toBe(150);
    expect(mapPeakRankToSoftReset(PlayerRankNo.FURSAN, config)).toEqual(
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.II,
        rankXp: 100,
      }),
    );
    expect(mapPeakRankToSoftReset(PlayerRankNo.SAQR, config)).toEqual(
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        rankXp: 50,
      }),
    );
    expect(mapPeakRankToSoftReset(PlayerRankNo.SALIK, config)).toEqual(
      expect.objectContaining({
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 0,
        placementRemaining: 5,
      }),
    );
  });

  it('covers every PlayerRankNo in the PDF table', () => {
    const ranks = Object.values(PlayerRankNo).filter(
      (v): v is PlayerRankNo => typeof v === 'number',
    );
    for (const rank of ranks) {
      expect(SOFT_RESET_BY_PEAK[rank]).toBeDefined();
    }
  });

  it('decrements placement remaining to a floor of 0', () => {
    expect(nextPlacementRemaining(5)).toBe(4);
    expect(nextPlacementRemaining(1)).toBe(0);
    expect(nextPlacementRemaining(0)).toBe(0);
  });
});
