import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';
import { calculateRankXp } from '@/modules/rank-config/rank-xp.calculator';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
} from '@/modules/rank-config/types/rank-xp.types';
import { RankSubTier } from './schemas/player-rank-state.schema';
import {
  applyRankXpDelta,
  RankLadderSnapshot,
  RankProgressionEventType,
} from './rank-progression.engine';

/**
 * Exhaustive RankXP + progression case matrix (PDF rules vs our engine).
 * Complements Monte Carlo season sims — every promote/demote/shield/quit path.
 */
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

describe('Rank system comprehensive cases', () => {
  describe('Drift Duel RankXP', () => {
    it('win base +25 same-rank, no bonuses', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.WIN,
          playerRank: PlayerRankNo.SAQR,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 1000,
          opponentDriftScore: 1000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
          duelWinStreakBeforeMatch: 0,
        },
        config,
      );
      expect(r.total_rank_xp).toBe(25);
    });

    it('loss base −15 same-rank', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.LOSS,
          playerRank: PlayerRankNo.SAQR,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 1000,
          opponentDriftScore: 1000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
          duelWinStreakBeforeMatch: 0,
        },
        config,
      );
      expect(r.total_rank_xp).toBe(-15);
    });

    it('quit overrides to −30', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.WIN,
          playerRank: PlayerRankNo.SAQR,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 50000,
          opponentDriftScore: 100,
          highestSingleDriftScore: 9000,
          topSpeedKmh: 200,
          duelWinStreakBeforeMatch: 5,
          exitKind: RankExitKind.QUIT,
        },
        config,
      );
      expect(r.overridden).toBe(true);
      expect(r.total_rank_xp).toBe(-30);
    });

    it('disconnect overrides to −20', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.WIN,
          playerRank: PlayerRankNo.SAQR,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 50000,
          opponentDriftScore: 100,
          highestSingleDriftScore: 9000,
          topSpeedKmh: 200,
          duelWinStreakBeforeMatch: 5,
          exitKind: RankExitKind.DISCONNECT,
        },
        config,
      );
      expect(r.overridden).toBe(true);
      expect(r.total_rank_xp).toBe(-20);
    });

    it('win vs 2+ higher applies ×1.4 on base', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.WIN,
          playerRank: PlayerRankNo.SAQR, // 5
          opponentRank: PlayerRankNo.AMEER, // 3 → delta +2
          playerDriftScore: 1000,
          opponentDriftScore: 1000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
          duelWinStreakBeforeMatch: 0,
        },
        config,
      );
      expect(r.mode).toBe(RankedMode.DRIFT_DUEL);
      if (r.mode === RankedMode.DRIFT_DUEL) {
        expect(r.rank_diff_multiplier).toBe(1.4);
        expect(r.base_after_multiplier).toBe(35);
      }
    });

    it('win streak uses post-win count (before=1 → after=2 → +5)', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.WIN,
          playerRank: PlayerRankNo.SAQR,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 1000,
          opponentDriftScore: 1000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
          duelWinStreakBeforeMatch: 1,
        },
        config,
      );
      if (r.mode === RankedMode.DRIFT_DUEL) {
        expect(r.win_streak_xp).toBe(5);
      }
    });
  });

  describe('Elimination RankXP', () => {
    it('1st place base +30', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.ELIMINATION,
          position: 1,
          lobbySize: 6,
          playerDriftScore: 1000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
          reachedFinal3: true,
          playerRank: PlayerRankNo.SAQR,
          peers: [
            { rank: PlayerRankNo.SAQR, driftScore: 900, position: 2, outlastedByPlayer: true },
            { rank: PlayerRankNo.SAQR, driftScore: 800, position: 3, outlastedByPlayer: true },
            { rank: PlayerRankNo.SAQR, driftScore: 700, position: 4, outlastedByPlayer: true },
            { rank: PlayerRankNo.SAQR, driftScore: 600, position: 5, outlastedByPlayer: true },
            { rank: PlayerRankNo.SAQR, driftScore: 500, position: 6, outlastedByPlayer: true },
          ],
        },
        config,
      );
      expect(r.total_rank_xp).toBeGreaterThanOrEqual(30);
    });

    it('quit pre Final-3 → −30', () => {
      const r = calculateRankXp(
        {
          mode: RankedMode.ELIMINATION,
          position: 5,
          lobbySize: 6,
          playerDriftScore: 1000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
          reachedFinal3: false,
          playerRank: PlayerRankNo.SAQR,
          peers: [],
          quitAfterFinal3: false,
          exitKind: RankExitKind.QUIT,
        },
        config,
      );
      expect(r.total_rank_xp).toBe(-30);
    });
  });

  describe('Promotion tree', () => {
    it('Salik → Saqr I + shield', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SALIK, subTier: RankSubTier.NONE, rankXp: 290 }),
        20,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SAQR);
      expect(r.state.subTier).toBe(RankSubTier.I);
      expect(r.state.demotionShieldActive).toBe(true);
    });

    it.each([
      [RankSubTier.I, RankSubTier.II],
      [RankSubTier.II, RankSubTier.III],
    ] as const)('Saqr silent sub %s → %s', (from, to) => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SAQR, subTier: from, rankXp: 190 }),
        20,
        config,
      );
      expect(r.state.subTier).toBe(to);
      expect(r.events[0].type).toBe(RankProgressionEventType.SUB_TIER_PROMOTE);
    });

    it('Saqr III → Fursan I + shield', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SAQR, subTier: RankSubTier.III, rankXp: 195 }),
        10,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.FURSAN);
      expect(r.state.demotionShieldActive).toBe(true);
    });

    it('Fursan III → Ameer I', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.FURSAN, subTier: RankSubTier.III, rankXp: 300 }),
        0,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.AMEER);
      expect(r.state.subTier).toBe(RankSubTier.I);
    });

    it('Ameer III → Malik I', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.AMEER, subTier: RankSubTier.III, rankXp: 400 }),
        0,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.MALIK);
    });

    it('Malik III → Sultan X', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.MALIK, subTier: RankSubTier.III, rankXp: 500 }),
        0,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(r.state.subTier).toBe(RankSubTier.NONE);
    });

    it('Sultan X does not promote further; XP can exceed bar', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SULTAN_X, subTier: RankSubTier.NONE, rankXp: 2500 }),
        100,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(r.state.rankXp).toBe(2600);
      expect(r.events).toHaveLength(0);
    });

    it('multi-bar climb in one delta (Salik → Saqr II)', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SALIK, subTier: RankSubTier.NONE, rankXp: 0 }),
        520, // 300 + 200 + 20
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SAQR);
      expect(r.state.subTier).toBe(RankSubTier.II);
      expect(r.state.rankXp).toBe(20);
    });
  });

  describe('Demotion + shield', () => {
    it('Salik never demotes; floors at 0', () => {
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SALIK, subTier: RankSubTier.NONE, rankXp: 10 }),
        -50,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SALIK);
      expect(r.state.rankXp).toBe(0);
    });

    it('sub-tier demote Saqr II → I with threshold+overflow', () => {
      // 50 - 80 = -30 → I @ 200 + (-30) = 170
      const r = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SAQR, subTier: RankSubTier.II, rankXp: 50 }),
        -80,
        config,
      );
      expect(r.state.subTier).toBe(RankSubTier.I);
      expect(r.state.rankXp).toBe(170);
      expect(r.events[0].type).toBe(RankProgressionEventType.SUB_TIER_DEMOTE);
    });

    it('shield absorbs Saqr I demote → floor 0, no rank drop', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 40,
          demotionShieldActive: true,
        }),
        -60,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SAQR);
      expect(r.state.rankXp).toBe(0);
      expect(r.state.demotionShieldActive).toBe(false);
      expect(r.events.map((e) => e.type)).toContain(
        RankProgressionEventType.SHIELD_ABSORB,
      );
    });

    it('Saqr I no shield → Salik @ 250', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
          rankXp: 10,
          demotionShieldActive: false,
        }),
        -30,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SALIK);
      expect(r.state.rankXp).toBe(250);
      expect(r.events[0].type).toBe(RankProgressionEventType.FULL_RANK_DEMOTE);
    });

    it('Fursan I no shield → soft-land Saqr III @ 150', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.I,
          rankXp: 5,
          demotionShieldActive: false,
        }),
        -20,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SAQR);
      expect(r.state.subTier).toBe(RankSubTier.III);
      expect(r.state.rankXp).toBe(150);
    });

    it('Ameer I no shield → Fursan III @ 225', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.AMEER,
          subTier: RankSubTier.I,
          rankXp: 0,
          demotionShieldActive: false,
        }),
        -1,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.FURSAN);
      expect(r.state.subTier).toBe(RankSubTier.III);
      expect(r.state.rankXp).toBe(225);
    });

    it('Malik I no shield → Ameer III @ 300', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.MALIK,
          subTier: RankSubTier.I,
          rankXp: 0,
          demotionShieldActive: false,
        }),
        -1,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.AMEER);
      expect(r.state.subTier).toBe(RankSubTier.III);
      expect(r.state.rankXp).toBe(300);
    });

    it('Sultan X loss floors XP; does not demote to Malik', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SULTAN_X,
          subTier: RankSubTier.NONE,
          rankXp: 10,
          demotionShieldActive: false,
        }),
        -50,
        config,
      );
      expect(r.state.rank).toBe(PlayerRankNo.SULTAN_X);
      expect(r.state.rankXp).toBe(0);
    });

    it('Sultan X shield absorbs once', () => {
      const r = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SULTAN_X,
          subTier: RankSubTier.NONE,
          rankXp: 5,
          demotionShieldActive: true,
        }),
        -40,
        config,
      );
      expect(r.state.demotionShieldActive).toBe(false);
      expect(r.state.rankXp).toBe(0);
      expect(r.events.map((e) => e.type)).toContain(
        RankProgressionEventType.SHIELD_ABSORB,
      );
    });
  });

  describe('calc → progression pipeline', () => {
    it('quit then apply drops XP without inventing bonuses', () => {
      const xp = calculateRankXp(
        {
          mode: RankedMode.DRIFT_DUEL,
          outcome: RankMatchOutcome.WIN,
          playerRank: PlayerRankNo.SAQR,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 20000,
          opponentDriftScore: 1000,
          highestSingleDriftScore: 9000,
          topSpeedKmh: 180,
          duelWinStreakBeforeMatch: 4,
          exitKind: RankExitKind.QUIT,
        },
        config,
      );
      const applied = applyRankXpDelta(
        snap({
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.II,
          rankXp: 50,
          duelWinStreak: 4,
        }),
        xp.total_rank_xp,
        config,
        { duelWinStreakAfterMatch: 0 },
      );
      expect(xp.total_rank_xp).toBe(-30);
      expect(applied.state.duelWinStreak).toBe(0);
    });

    it('promote then shield absorbs next loss', () => {
      const promote = applyRankXpDelta(
        snap({ rank: PlayerRankNo.SALIK, subTier: RankSubTier.NONE, rankXp: 280 }),
        40,
        config,
      );
      expect(promote.state.demotionShieldActive).toBe(true);

      const absorb = applyRankXpDelta(promote.state, -100, config);
      expect(absorb.state.rank).toBe(PlayerRankNo.SAQR);
      expect(absorb.state.demotionShieldActive).toBe(false);
      expect(absorb.events.map((e) => e.type)).toContain(
        RankProgressionEventType.SHIELD_ABSORB,
      );
    });
  });
});
