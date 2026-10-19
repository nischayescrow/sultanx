import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';
import { RankSubTier } from './schemas/player-rank-state.schema';
import {
  applyRankXpDelta,
  effectiveBoardRankXpDelta,
  RankLadderSnapshot,
  RankProgressionEventType,
} from './rank-progression.engine';

const config = buildDefaultRankConfigPayload() as RankConfigConstants;

function snap(
  partial: Partial<RankLadderSnapshot> &
    Pick<RankLadderSnapshot, 'rank' | 'subTier' | 'rankXp'>,
): RankLadderSnapshot {
  return {
    demotionShieldActive: false,
    duelWinStreak: 0,
    peakRankThisSeason: partial.rank,
    lastRankedMatchAt: null,
    ...partial,
  };
}

describe('rank-progression.engine', () => {
  describe('promotions', () => {
    it('Salik ≥300 → Saqr I with shield and overflow', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          rankXp: 280,
        }),
        50,
        config,
      );
      // 330 → Saqr I with 30
      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.state.subTier).toBe(RankSubTier.I);
      expect(result.state.rankXp).toBe(30);
      expect(result.state.demotionShieldActive).toBe(true);
      expect(result.events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: RankProgressionEventType.FULL_RANK_PROMOTE,
            fromRank: PlayerRankNo.SALIK,
            toRank: PlayerRankNo.SAQR,
          }),
        ]),
      );
    });

    it('silent sub-tier promote Saqr I → II', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 180,
        }),
        40,
        config,
      );
      expect(result.state.subTier).toBe(RankSubTier.II);
      expect(result.state.rankXp).toBe(20);
      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.events[0].type).toBe(
        RankProgressionEventType.SUB_TIER_PROMOTE,
      );
    });

    it('Saqr III filled → Fursan I with shield', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.III,
          rankXp: 190,
          demotionShieldActive: false,
        }),
        20,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.FURSAN);
      expect(result.state.subTier).toBe(RankSubTier.I);
      expect(result.state.rankXp).toBe(10);
      expect(result.state.demotionShieldActive).toBe(true);
    });

    it('Malik III → Sultan X', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.MALIK,
          subTier: RankSubTier.III,
          rankXp: 500,
        }),
        0,
        config,
        { touchLastRankedMatchAt: false },
      );
      // exactly at threshold with delta 0 still promotes if already >= 
      // 500 >= 500 → promote
      expect(result.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(result.state.subTier).toBe(RankSubTier.NONE);
      expect(result.state.demotionShieldActive).toBe(true);
    });

    it('multi-threshold overflow Salik +650 cascades into Saqr II', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          rankXp: 0,
        }),
        650,
        config,
      );
      // 650-300=350 into Saqr I; 350-200=150 into Saqr II
      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.state.subTier).toBe(RankSubTier.II);
      expect(result.state.rankXp).toBe(150);
    });

    it('Sultan X does not promote further when XP exceeds bar', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SULTAN_X,
          subTier: RankSubTier.NONE,
          rankXp: 1900,
        }),
        200,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(result.state.rankXp).toBe(2100);
      expect(
        result.events.filter(
          (e) => e.type === RankProgressionEventType.FULL_RANK_PROMOTE,
        ),
      ).toHaveLength(0);
    });
  });

  describe('demotions', () => {
    it('sub-tier demote with overflow: Saqr II @50 lose 80 → Saqr I @170', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.II,
          rankXp: 50,
        }),
        -80,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.state.subTier).toBe(RankSubTier.I);
      expect(result.state.rankXp).toBe(170);
      expect(result.events[0].type).toBe(
        RankProgressionEventType.SUB_TIER_DEMOTE,
      );
    });

    it('shield absorbs demotion at Rank I', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.I,
          rankXp: 10,
          demotionShieldActive: true,
        }),
        -40,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.FURSAN);
      expect(result.state.subTier).toBe(RankSubTier.I);
      expect(result.state.rankXp).toBe(0);
      expect(result.state.demotionShieldActive).toBe(false);
      expect(result.events[0].type).toBe(
        RankProgressionEventType.SHIELD_ABSORB,
      );
    });

    it('Fursan I no shield → Saqr III at 75% (150)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.I,
          rankXp: 5,
          demotionShieldActive: false,
        }),
        -20,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SAQR);
      expect(result.state.subTier).toBe(RankSubTier.III);
      expect(result.state.rankXp).toBe(150);
    });

    it('Saqr I → Salik at 250', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 10,
          demotionShieldActive: false,
        }),
        -50,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SALIK);
      expect(result.state.subTier).toBe(RankSubTier.NONE);
      expect(result.state.rankXp).toBe(250);
    });

    it('Salik floors at 0', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          rankXp: 10,
        }),
        -50,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SALIK);
      expect(result.state.rankXp).toBe(0);
    });

    it('Sultan X match loss floors at 0 without demoting to Malik', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SULTAN_X,
          subTier: RankSubTier.NONE,
          rankXp: 10,
          demotionShieldActive: false,
        }),
        -40,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(result.state.rankXp).toBe(0);
    });
  });

  describe('options', () => {
    it('updates duel win streak when provided', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 0,
          duelWinStreak: 2,
        }),
        10,
        config,
        { duelWinStreakAfterMatch: 3 },
      );
      expect(result.state.duelWinStreak).toBe(3);
      expect(result.state.lastRankedMatchAt).toBeInstanceOf(Date);
    });
  });

  describe('effectiveBoardRankXpDelta', () => {
    it('passes through positive match RankXP', () => {
      expect(
        effectiveBoardRankXpDelta({
          previousRankXp: 8,
          currentRankXp: 48,
          calculatedDelta: 40,
          events: [],
        }),
      ).toBe(40);
    });

    it('clamps floored Salik loss to XP actually removed from the bar', () => {
      expect(
        effectiveBoardRankXpDelta({
          previousRankXp: 8,
          currentRankXp: 0,
          calculatedDelta: -30,
          events: [],
        }),
      ).toBe(-8);
    });

    it('returns 0 when already at 0 RankXP', () => {
      expect(
        effectiveBoardRankXpDelta({
          previousRankXp: 0,
          currentRankXp: 0,
          calculatedDelta: -30,
          events: [],
        }),
      ).toBe(0);
    });

    it('clamps shield absorb to XP actually removed from the bar', () => {
      expect(
        effectiveBoardRankXpDelta({
          previousRankXp: 50,
          currentRankXp: 0,
          calculatedDelta: -100,
          events: [
            {
              type: RankProgressionEventType.SHIELD_ABSORB,
              rank: PlayerRankNo.FURSAN,
              subTier: RankSubTier.I,
            },
          ],
        }),
      ).toBe(-50);
    });

    it('keeps full calculated loss when a demotion consumes the debt', () => {
      expect(
        effectiveBoardRankXpDelta({
          previousRankXp: 5,
          currentRankXp: 150,
          calculatedDelta: -20,
          events: [
            {
              type: RankProgressionEventType.FULL_RANK_DEMOTE,
              fromRank: PlayerRankNo.FURSAN,
              toRank: PlayerRankNo.SAQR,
              toSubTier: RankSubTier.III,
              rankXp: 150,
            },
          ],
        }),
      ).toBe(-20);
    });

    it('passes through normal in-bar losses', () => {
      expect(
        effectiveBoardRankXpDelta({
          previousRankXp: 100,
          currentRankXp: 70,
          calculatedDelta: -30,
          events: [],
        }),
      ).toBe(-30);
    });
  });
});
