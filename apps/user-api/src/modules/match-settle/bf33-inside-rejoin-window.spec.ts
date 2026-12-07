import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ParticipantExit } from '@/modules/match/types/match.types';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import type { ScoreResult } from '@/modules/scoring/scoring.types';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { buildDefaultRankConfigPayload } from '@/modules/rank-config/defaults/default-rank-config';
import {
  calculateDriftDuelRankXp,
  calculateEliminationRankXp,
} from '@/modules/rank-config/rank-xp.calculator';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
} from '@/modules/rank-config/types/rank-xp.types';
import type { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';
import { matchRc } from './match-exp.calculator';
import {
  endedInsideRejoinWindow,
  planMatch,
  type ParticipantPlan,
  type SlotScore,
} from './settle-plan';

/**
 * BF33 · Rank #4, Elimination #21, Game Modes #18 (Ashish §57 #3): a
 * disconnected Captain whose race ends while the 90 s rejoin window is still
 * running has NO disconnect penalty: they keep the result reached, the match
 * counts as completed and Base pay is paid. The −20 RXP applies only once
 * the 90 s ran out before the end.
 */
const T0 = new Date('2027-01-08T10:00:00.000Z');
const SEC = 20; // ticks per second
const BASE_PAY = 10;
const RANK = buildDefaultRankConfigPayload() as RankConfigConstants;
const RULES = { rc_divisor: 5 } as never;

/** The exit → RankExitKind mapping of MatchSettleService.rankXp. */
const exitKind = (p: ParticipantPlan) =>
  p.rewardExit === 'quit'
    ? RankExitKind.QUIT
    : p.rewardExit === 'disconnect'
      ? RankExitKind.DISCONNECT
      : RankExitKind.NONE;

function scoreOf(points: number, windows: number[] = []): ScoreResult {
  return {
    stats: {
      drift_points: points,
      longest_drift_ms: 0,
      peak_drift_speed_dkmh: 0,
      best_single_drift: 0,
      drift_count: 0,
      drift_ms: 0,
      active_ms: 120_000,
    },
    drifts: [],
    windows: windows.map((p, i) => ({ window: i + 1, points_q: p * 4 })),
  } as unknown as ScoreResult;
}

describe('BF33 · Drift Duel: the race ends inside the 90 s (Rank #4)', () => {
  /** 120 s Duel; slot 0 drops at `awayS` and never comes back. */
  function duel(awayS: number): MatchRow {
    const away = new Date(T0.getTime() + awayS * 1000);
    const end = new Date(T0.getTime() + 120_000);
    return {
      mode: GameModeCode.DRIFT_DUEL,
      startedAt: T0,
      endsAt: end,
      // The deadline (end + 60 s) marked slot 0 disconnected; ended at the end.
      endedAt: end,
      durationS: 120,
      windows: [],
      participants: [0, 1].map((slot) => ({
        ticketId: `t${slot}`,
        slot,
        exit: slot === 0 ? ParticipantExit.DISCONNECTED : null,
        exitAt: slot === 0 ? new Date(end.getTime() + 60_000) : null,
        lastSeenAt: slot === 0 ? away : end,
      })),
    } as unknown as MatchRow;
  }
  const slots = (): SlotScore[] => [
    { slot: 0, ticketId: 't0', voided: false, score: scoreOf(9_000) },
    { slot: 1, ticketId: 't1', voided: false, score: scoreOf(2_000) },
  ];
  const rxp = (p: ParticipantPlan, theirs: number) =>
    calculateDriftDuelRankXp(
      {
        mode: RankedMode.DRIFT_DUEL,
        outcome:
          p.outcome === 'win'
            ? RankMatchOutcome.WIN
            : p.outcome === 'draw'
              ? RankMatchOutcome.DRAW
              : RankMatchOutcome.LOSS,
        playerRank: PlayerRankNo.SAQR,
        opponentRank: PlayerRankNo.SAQR,
        playerDriftScore: p.stats.drift_points,
        opponentDriftScore: theirs,
        highestSingleDriftScore: 0,
        topSpeedKmh: 0,
        duelWinStreakBeforeMatch: 0,
        exitKind: exitKind(p),
      },
      RANK,
    ).total_rank_xp;

  it('race ends at 60 s away (dropped at 60 s): completed, keeps the win, Base pay, no −20', () => {
    const match = duel(60);
    expect(endedInsideRejoinWindow(match, match.participants[0])).toBe(true);
    const plan = planMatch(match, slots(), 50);
    const me = plan.participants.find((p) => p.slot === 0)!;
    expect(me).toMatchObject({
      outcome: 'win',
      position: 1,
      rewardExit: 'completed',
      outTick: null,
    });
    expect(matchRc(RULES, 0, me.rewardExit, BASE_PAY).base_pay).toBe(BASE_PAY);
    expect(rxp(me, 2_000)).toBeGreaterThan(0);
    expect(rxp(me, 2_000)).not.toBe(-20);
    // The opponent simply lost on points (no "opponent wins" override).
    expect(plan.participants.find((p) => p.slot === 1)).toMatchObject({
      outcome: 'loss',
      rewardExit: 'completed',
    });
  });

  it('89 s away at the end: still inside, no penalty', () => {
    const plan = planMatch(duel(31), slots(), 50);
    expect(plan.participants.find((p) => p.slot === 0)!.rewardExit).toBe(
      'completed',
    );
  });

  it('90 s pass before the end (dropped at 30 s / 20 s): −20 RXP, no Base pay, the opponent wins', () => {
    for (const awayS of [30, 20]) {
      const match = duel(awayS);
      expect(endedInsideRejoinWindow(match, match.participants[0])).toBe(false);
      const plan = planMatch(match, slots(), 50);
      const me = plan.participants.find((p) => p.slot === 0)!;
      expect(me).toMatchObject({
        outcome: 'loss',
        rewardExit: 'disconnect',
        outTick: awayS * SEC,
      });
      expect(matchRc(RULES, 0, me.rewardExit, BASE_PAY).base_pay).toBe(0);
      expect(rxp(me, 2_000)).toBe(-20);
      expect(plan.participants.find((p) => p.slot === 1)!.outcome).toBe('win');
    }
  });

  it('only a disconnect is forgiven: a quit at 60 s is still a quit (−30)', () => {
    const match = duel(60);
    const p0 = match.participants[0] as unknown as {
      exit: ParticipantExit;
      exitAt: Date;
    };
    p0.exit = ParticipantExit.QUIT;
    p0.exitAt = new Date(T0.getTime() + 60_000);
    expect(endedInsideRejoinWindow(match, match.participants[0])).toBe(false);
    const me = planMatch(match, slots(), 50).participants.find(
      (p) => p.slot === 0,
    )!;
    expect(me.rewardExit).toBe('quit');
    expect(rxp(me, 2_000)).toBe(-30);
  });
});

describe('BF33 · Elimination: a disconnected leader whose race ends inside the 90 s (Elimination #21)', () => {
  // 4 windows of 60 s: cuts at 60 / 120 / 180 / 240 s.
  const WINDOWS = [1, 2, 3, 4].map((w) => ({
    window: w,
    start_tick: (w - 1) * 60 * SEC,
    end_tick: w * 60 * SEC,
  }));
  /** Slot 0 (the leader) drops at `awayS`; `null` = raced to the end. */
  function elim(awayS: number | null): MatchRow {
    const end = new Date(T0.getTime() + 240_000);
    const away = awayS === null ? end : new Date(T0.getTime() + awayS * 1000);
    return {
      mode: GameModeCode.ELIMINATION,
      startedAt: T0,
      endsAt: end,
      endedAt: end,
      durationS: 240,
      windows: WINDOWS,
      bots: [],
      participants: [0, 1, 2, 3, 4].map((slot) => ({
        ticketId: `t${slot}`,
        slot,
        exit:
          slot === 0 && awayS !== null ? ParticipantExit.DISCONNECTED : null,
        exitAt:
          slot === 0 && awayS !== null
            ? new Date(end.getTime() + 60_000)
            : null,
        lastSeenAt: slot === 0 ? away : end,
      })),
    } as unknown as MatchRow;
  }
  // Slot 0 leads every window by a wide margin, even with the last window
  // half raced (it stopped scoring when it dropped).
  const slots = (): SlotScore[] =>
    [
      [5_000, 5_000, 5_000, 2_000],
      [900, 900, 900, 900],
      [800, 800, 800, 800],
      [700, 700, 700, 700],
      [100, 100, 100, 100],
    ].map((w, slot) => ({
      slot,
      ticketId: `t${slot}`,
      voided: false,
      score: scoreOf(
        w.reduce((a, b) => a + b, 0),
        w,
      ),
    }));
  const me = (plan: ReturnType<typeof planMatch>) =>
    plan.participants.find((p) => p.slot === 0)!;
  const rxp = (p: ParticipantPlan) =>
    calculateEliminationRankXp(
      {
        mode: RankedMode.ELIMINATION,
        position: p.position ?? 5,
        lobbySize: 5,
        playerDriftScore: p.stats.drift_points,
        highestSingleDriftScore: 0,
        topSpeedKmh: 0,
        reachedFinal3: p.rewardExit === 'completed' && (p.position ?? 5) <= 3,
        playerRank: PlayerRankNo.SAQR,
        peers: [],
        exitKind: exitKind(p),
      },
      RANK,
    ).total_rank_xp;

  it('race ends at 60 s away (dropped at 180 s, leading): keeps 1st, completed, Base pay, no −20', () => {
    const raced = me(planMatch(elim(null), slots(), 50));
    const plan = planMatch(elim(180), slots(), 50);
    expect(me(plan)).toMatchObject({
      position: raced.position,
      outcome: raced.outcome,
      rewardExit: 'completed',
    });
    expect(me(plan).position).toBe(1);
    expect(matchRc(RULES, 0, me(plan).rewardExit, BASE_PAY).base_pay).toBe(
      BASE_PAY,
    );
    expect(rxp(me(plan))).not.toBe(-20);
  });

  it('90 s pass before the end (dropped at 140 s): −20 RXP, no Base pay, lowest open place at 230 s', () => {
    const plan = planMatch(elim(140), slots(), 50);
    expect(me(plan)).toMatchObject({ rewardExit: 'disconnect' });
    expect(me(plan).placement).toMatchObject({
      reason: 'left',
      outTick: 230 * SEC,
    });
    expect(me(plan).position).toBe(2); // the lowest open place after the 180 s cut
    expect(matchRc(RULES, 0, me(plan).rewardExit, BASE_PAY).base_pay).toBe(0);
    expect(rxp(me(plan))).toBe(-20);
  });
});
