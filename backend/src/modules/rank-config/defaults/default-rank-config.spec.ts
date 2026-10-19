import { DEFAULT_RANK_LADDER } from './default-rank-config';
import { buildDefaultRankConfigPayload } from './default-rank-config';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

describe('default-rank-config', () => {
  it('includes all six ranks with Rank_Algorithm XP thresholds', () => {
    const byRank = new Map(DEFAULT_RANK_LADDER.map((t) => [t.rank, t]));
    expect(byRank.get(PlayerRankNo.SALIK)?.xpPerSubTier).toBe(300);
    expect(byRank.get(PlayerRankNo.SAQR)?.xpPerSubTier).toBe(500);
    expect(byRank.get(PlayerRankNo.SAQR)?.subTierCount).toBe(3);
    expect(byRank.get(PlayerRankNo.FURSAN)?.xpPerSubTier).toBe(750);
    expect(byRank.get(PlayerRankNo.AMEER)?.xpPerSubTier).toBe(1000);
    expect(byRank.get(PlayerRankNo.MALIK)?.xpPerSubTier).toBe(1250);
    expect(byRank.get(PlayerRankNo.SULTAN_X)?.xpPerSubTier).toBe(5000);
    expect(byRank.get(PlayerRankNo.SULTAN_X)?.subTierCount).toBe(0);
  });

  it('buildDefaultRankConfigPayload is ACTIVE with duel/elim tables', () => {
    const payload = buildDefaultRankConfigPayload();
    expect(payload.status).toBe('active');
    expect(payload.driftDuel.winBaseXp).toBe(25);
    expect(payload.driftDuel.lossBaseXp).toBe(-15);
    expect(payload.elimination.placementXp[0]).toEqual({ place: 1, xp: 30 });
    expect(payload.demotion.salikLandingXp).toBe(250);
    expect(payload.decay.xpPerDay).toBe(20);
  });
});
