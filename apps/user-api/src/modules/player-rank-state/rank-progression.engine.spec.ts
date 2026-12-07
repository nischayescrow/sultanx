import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { buildDefaultRankConfigPayload } from '@/modules/rank-config/defaults/default-rank-config';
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
  // GDD ladder (RA Formulas #16): Salik 200 · Saqr/Fursan/Ameer/Malik ×3 at
  // 500/750/1,000/2,000 · Sultan X 5,000.
  describe('gain without carry (RA Formulas #17)', () => {
    it('Salik reaching 200 → Saqr I at 0; the excess is not carried', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          rankXp: 180,
        }),
        50,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        rankXp: 0,
        peakRankThisSeason: PlayerRankNo.SAQR,
        demotionShieldActive: false,
      });
      expect(result.events).toEqual([
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE,
          fromRank: PlayerRankNo.SALIK,
          toRank: PlayerRankNo.SAQR,
          toSubTier: RankSubTier.I,
        },
      ]);
    });

    it('silent sub-tier promote Saqr I → II at 0', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 480,
        }),
        40,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.II,
        rankXp: 0,
      });
      expect(result.events.map((e) => e.type)).toEqual([
        RankProgressionEventType.SUB_TIER_PROMOTE,
      ]);
    });

    it('Saqr III filled → Fursan I at 0', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.III,
          rankXp: 490,
        }),
        20,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.I,
        rankXp: 0,
      });
    });

    it('Malik III reaching 2,000 → Sultan X at 0', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.MALIK,
          subTier: RankSubTier.III,
          rankXp: 1990,
        }),
        30,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
        rankXp: 0,
      });
    });

    it('a huge gain still promotes one step only (Salik +650 → Saqr I at 0)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          rankXp: 0,
        }),
        650,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        rankXp: 0,
      });
      expect(result.events).toHaveLength(1);
    });

    it('below the bar the gain is added (C = C + X)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.II,
          rankXp: 100,
        }),
        43,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.II,
        rankXp: 143,
      });
      expect(result.events).toEqual([]);
    });

    it('Sultan X has no next step and keeps its RXP above the bar', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SULTAN_X,
          subTier: RankSubTier.NONE,
          rankXp: 4900,
        }),
        200,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(result.state.rankXp).toBe(5100);
      expect(result.events).toEqual([]);
    });
  });

  describe('loss floored at the full rank entry (RA Formulas #18)', () => {
    it('RA rule 10: Saqr II at 50, lose 80 → Saqr I at 470 (overflow carries)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.II,
          rankXp: 50,
        }),
        -80,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        rankXp: 470,
      });
      expect(result.events).toEqual([
        {
          type: RankProgressionEventType.SUB_TIER_DEMOTE,
          rank: PlayerRankNo.SAQR,
          fromSubTier: RankSubTier.II,
          toSubTier: RankSubTier.I,
          rankXp: 470,
        },
      ]);
    });

    it('Saqr I at 10, lose 18 → Saqr I at 0 (no drop to Salik)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 10,
        }),
        -18,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        rankXp: 0,
      });
      expect(result.events).toEqual([]);
    });

    it('Fursan I at 0 + loss → Fursan I at 0 (no demotion between ranks)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.I,
          rankXp: 0,
        }),
        -30,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.I,
        rankXp: 0,
        demotionShieldActive: false,
      });
      expect(result.events).toEqual([]);
    });

    it('a big loss from III stops at the rank floor (Ameer III 100, −2,500 → Ameer I 0)', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.AMEER,
          subTier: RankSubTier.III,
          rankXp: 100,
        }),
        -2500,
        config,
      );
      expect(result.state).toMatchObject({
        rank: PlayerRankNo.AMEER,
        subTier: RankSubTier.I,
        rankXp: 0,
      });
      expect(result.events.map((e) => e.type)).toEqual([
        RankProgressionEventType.SUB_TIER_DEMOTE,
        RankProgressionEventType.SUB_TIER_DEMOTE,
      ]);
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

    it('Sultan X floors at 0 without demoting to Malik', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SULTAN_X,
          subTier: RankSubTier.NONE,
          rankXp: 10,
        }),
        -40,
        config,
      );
      expect(result.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(result.state.rankXp).toBe(0);
    });

    it('ignores a stale shield flag from an old row', () => {
      const result = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.II,
          rankXp: 10,
          demotionShieldActive: true,
        }),
        -40,
        config,
      );
      expect(result.state).toMatchObject({
        subTier: RankSubTier.I,
        rankXp: 720,
      });
      expect(result.events.map((e) => e.type)).toEqual([
        RankProgressionEventType.SUB_TIER_DEMOTE,
      ]);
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
