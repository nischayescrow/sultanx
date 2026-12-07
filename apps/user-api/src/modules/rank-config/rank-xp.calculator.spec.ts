import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { buildDefaultRankConfigPayload } from './defaults/default-rank-config';
import {
  calculateDriftDuelRankXp,
  calculateEliminationRankXp,
  calcDriftDuelRankDiffMultiplier,
  calcEliminationPlacementXp,
  fullRankDelta,
} from './rank-xp.calculator';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
} from './types/rank-xp.types';
import { RankConfigConstants } from './types/rank-config.types';

const config = buildDefaultRankConfigPayload() as RankConfigConstants;

describe('rank-xp.calculator', () => {
  describe('fullRankDelta / multipliers', () => {
    it('treats lower PlayerRankNo as higher prestige', () => {
      // SAQR(5) vs AMEER(3) → opponent 2 ranks higher
      expect(fullRankDelta(PlayerRankNo.SAQR, PlayerRankNo.AMEER)).toBe(2);
    });

    it('applies punch-up and anti-farm multipliers on win', () => {
      expect(
        calcDriftDuelRankDiffMultiplier(
          RankMatchOutcome.WIN,
          PlayerRankNo.SAQR,
          PlayerRankNo.AMEER,
          config.driftDuel,
        ),
      ).toBe(1.4);

      expect(
        calcDriftDuelRankDiffMultiplier(
          RankMatchOutcome.WIN,
          PlayerRankNo.AMEER,
          PlayerRankNo.SAQR,
          config.driftDuel,
        ),
      ).toBe(0.7);
    });

    it('amplifies loss vs lower ranks', () => {
      expect(
        calcDriftDuelRankDiffMultiplier(
          RankMatchOutcome.LOSS,
          PlayerRankNo.AMEER,
          PlayerRankNo.SAQR,
          config.driftDuel,
        ),
      ).toBe(1.4);
    });
  });

  describe('Drift Duel', () => {
    const baseWin = {
      mode: RankedMode.DRIFT_DUEL as const,
      outcome: RankMatchOutcome.WIN,
      playerRank: PlayerRankNo.SAQR,
      opponentRank: PlayerRankNo.SAQR,
      playerDriftScore: 10000,
      opponentDriftScore: 10000,
      highestSingleDriftScore: 0,
      topSpeedKmh: 0,
      duelWinStreakBeforeMatch: 0,
    };

    it('same-rank win: base 25 × 1.0', () => {
      const result = calculateDriftDuelRankXp(baseWin, config);
      expect(result.base_result_xp).toBe(25);
      expect(result.rank_diff_multiplier).toBe(1);
      expect(result.base_after_multiplier).toBe(25);
      expect(result.total_rank_xp).toBeGreaterThanOrEqual(25);
    });

    it('loss base is -15 from Fursan up, -8 in Salik/Saqr (cushion)', () => {
      const result = calculateDriftDuelRankXp(
        {
          ...baseWin,
          outcome: RankMatchOutcome.LOSS,
          playerRank: PlayerRankNo.FURSAN,
          opponentRank: PlayerRankNo.FURSAN,
        },
        config,
      );
      expect(result.base_result_xp).toBe(-15);
      expect(result.base_after_multiplier).toBe(-15);

      const cushioned = calculateDriftDuelRankXp(
        { ...baseWin, outcome: RankMatchOutcome.LOSS },
        config,
      );
      expect(cushioned.base_result_xp).toBe(-8);
    });

    it('draw base is +5', () => {
      const result = calculateDriftDuelRankXp(
        { ...baseWin, outcome: RankMatchOutcome.DRAW },
        config,
      );
      expect(result.base_result_xp).toBe(5);
      expect(result.win_streak_xp).toBe(0);
    });

    it('DP dominance adds +10', () => {
      const result = calculateDriftDuelRankXp(
        {
          ...baseWin,
          playerDriftScore: 13000,
          opponentDriftScore: 10000,
        },
        config,
      );
      expect(result.dp_bonus_xp).toBe(10);
    });

    it('DP dominated applies -8 from Fursan up, waived in Salik/Saqr', () => {
      const result = calculateDriftDuelRankXp(
        {
          ...baseWin,
          playerRank: PlayerRankNo.FURSAN,
          opponentRank: PlayerRankNo.FURSAN,
          playerDriftScore: 5000,
          opponentDriftScore: 10000,
        },
        config,
      );
      expect(result.dp_bonus_xp).toBe(-8);

      const cushioned = calculateDriftDuelRankXp(
        { ...baseWin, playerDriftScore: 5000, opponentDriftScore: 10000 },
        config,
      );
      expect(cushioned.dp_bonus_xp).toBe(0);
    });

    it('elite single drift tier 1 (+8 at 8000)', () => {
      const result = calculateDriftDuelRankXp(
        { ...baseWin, highestSingleDriftScore: 8000 },
        config,
      );
      expect(result.elite_single_drift_xp).toBe(8);
    });

    it('speed elite +5 at 160 km/h', () => {
      const result = calculateDriftDuelRankXp(
        { ...baseWin, topSpeedKmh: 160 },
        config,
      );
      expect(result.speed_bonus_xp).toBe(5);
    });

    it('win streak totals +10 at 3 consecutive wins', () => {
      // before=2 → after win streak=3 → +10
      const result = calculateDriftDuelRankXp(
        { ...baseWin, duelWinStreakBeforeMatch: 2 },
        config,
      );
      expect(result.win_streak_xp).toBe(10);
    });

    it('quit overrides all to -30', () => {
      const result = calculateDriftDuelRankXp(
        {
          ...baseWin,
          highestSingleDriftScore: 9000,
          topSpeedKmh: 200,
          exitKind: RankExitKind.QUIT,
        },
        config,
      );
      expect(result.overridden).toBe(true);
      expect(result.total_rank_xp).toBe(-30);
      expect(result.elite_single_drift_xp).toBe(0);
    });

    it('disconnect overrides to -20', () => {
      const result = calculateDriftDuelRankXp(
        { ...baseWin, exitKind: RankExitKind.DISCONNECT },
        config,
      );
      expect(result.total_rank_xp).toBe(-20);
    });

    it('anti-farm win vs 2+ lower reduces base', () => {
      const result = calculateDriftDuelRankXp(
        {
          ...baseWin,
          playerRank: PlayerRankNo.AMEER,
          opponentRank: PlayerRankNo.SAQR,
          playerDriftScore: 10000,
          opponentDriftScore: 10000,
          highestSingleDriftScore: 0,
          topSpeedKmh: 0,
        },
        config,
      );
      expect(result.rank_diff_multiplier).toBe(0.7);
      expect(result.base_after_multiplier).toBe(Math.round(25 * 0.7));
    });
  });

  describe('Elimination', () => {
    const peers = [
      {
        rank: PlayerRankNo.SAQR,
        driftScore: 9000,
        position: 2,
        outlastedByPlayer: true,
      },
      {
        rank: PlayerRankNo.AMEER,
        driftScore: 8000,
        position: 3,
        outlastedByPlayer: true,
      },
      {
        rank: PlayerRankNo.FURSAN,
        driftScore: 7000,
        position: 4,
        outlastedByPlayer: false,
      },
      {
        rank: PlayerRankNo.SAQR,
        driftScore: 6000,
        position: 5,
        outlastedByPlayer: false,
      },
      {
        rank: PlayerRankNo.SALIK,
        driftScore: 5000,
        position: 6,
        outlastedByPlayer: false,
      },
    ];

    const baseElim = {
      mode: RankedMode.ELIMINATION as const,
      position: 1,
      lobbySize: 6,
      playerDriftScore: 12000,
      highestSingleDriftScore: 0,
      topSpeedKmh: 0,
      reachedFinal3: true,
      playerRank: PlayerRankNo.SAQR,
      peers,
    };

    it('1st place base +30', () => {
      const result = calculateEliminationRankXp(baseElim, config);
      expect(result.placement_xp).toBe(30);
      expect(result.final3_survival_xp).toBe(5);
    });

    it('places 1st–5th pay 30/20/12/4/0 (5-player lobby)', () => {
      expect(
        [1, 2, 3, 4, 5].map((place) =>
          calcEliminationPlacementXp(place, 5, config.elimination),
        ),
      ).toEqual([30, 20, 12, 4, 0]);
      expect(calcEliminationPlacementXp(6, 6, config.elimination)).toBe(0);
    });

    it('outlast higher ranks stacks with cap', () => {
      // player SAQR(5); outlasted AMEER(3) → higher; outlasted SAQR → same
      const result = calculateEliminationRankXp(baseElim, config);
      expect(result.outlast_higher_xp).toBe(5); // one higher
      expect(result.outlast_same_xp).toBe(2); // one same
    });

    it('quit pre Final-3 → -30 override', () => {
      const result = calculateEliminationRankXp(
        {
          ...baseElim,
          exitKind: RankExitKind.QUIT,
          quitAfterFinal3: false,
        },
        config,
      );
      expect(result.overridden).toBe(true);
      expect(result.total_rank_xp).toBe(-30);
    });

    it('quit post Final-3 → -15 override', () => {
      const result = calculateEliminationRankXp(
        {
          ...baseElim,
          exitKind: RankExitKind.QUIT,
          quitAfterFinal3: true,
        },
        config,
      );
      expect(result.total_rank_xp).toBe(-15);
    });

    it('clamps absurd drift scores via inputCaps', () => {
      const result = calculateEliminationRankXp(
        {
          ...baseElim,
          playerDriftScore: 9_999_999,
          highestSingleDriftScore: 9_999_999,
          topSpeedKmh: 9999,
        },
        config,
      );
      // still computes; elite uses capped 50000 → still tier1
      expect(result.elite_single_drift_xp).toBe(8);
      expect(result.speed_bonus_xp).toBe(5);
    });
  });
});
