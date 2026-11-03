import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ParticipantExit } from '@/modules/match/types/match.types';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import type { ScoreResult } from '@/modules/scoring/scoring.types';
import { planMatch, type SlotScore } from './settle-plan';

/** A Drift Duel row: two humans, started at T0, 120 s. */
function duelMatch(exits: Array<ParticipantExit | null>): MatchRow {
  const T0 = new Date('2026-11-03T10:00:00.000Z');
  const at = new Date(T0.getTime() + 60_000);
  return {
    mode: GameModeCode.DRIFT_DUEL,
    startedAt: T0,
    endsAt: new Date(T0.getTime() + 120_000),
    durationS: 120,
    windows: [],
    participants: exits.map((exit, slot) => ({
      ticketId: `t${slot}`,
      slot,
      exit,
      exitAt: exit ? at : null,
      lastSeenAt: exit ? at : new Date(T0.getTime() + 120_000),
    })),
  } as unknown as MatchRow;
}

function slot(n: number, points: number): SlotScore {
  return {
    slot: n,
    ticketId: `t${n}`,
    voided: false,
    score: {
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
      windows: [],
    } as unknown as ScoreResult,
  };
}

describe('planMatch Drift Duel outcomes feeding ACH-002 (MF10)', () => {
  it('a quitter loses (not a draw) even when ahead on points', () => {
    const plan = planMatch(
      duelMatch([ParticipantExit.QUIT, null]),
      [slot(0, 9_000), slot(1, 100)],
      50,
    );
    const quitter = plan.participants.find((p) => p.slot === 0)!;
    expect(quitter).toMatchObject({
      outcome: 'loss',
      draw: false,
      rewardExit: 'quit',
    });
    expect(plan.participants.find((p) => p.slot === 1)!.outcome).toBe('win');
  });

  it('equal points within the tolerance is a draw for both', () => {
    const plan = planMatch(
      duelMatch([null, null]),
      [slot(0, 1_000), slot(1, 1_000)],
      50,
    );
    expect(plan.participants.every((p) => p.draw)).toBe(true);
  });
});
