import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ParticipantExit } from '@/modules/match/types/match.types';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import type { ScoreResult } from '@/modules/scoring/scoring.types';
import { planMatch, type SlotScore } from './settle-plan';

/** A Drift Duel row: two humans, started at T0, 120 s; leavers leave at `leaveS`. */
function duelMatch(
  exits: Array<ParticipantExit | null>,
  leaveS = 60,
): MatchRow {
  const T0 = new Date('2026-11-03T10:00:00.000Z');
  const at = new Date(T0.getTime() + leaveS * 1000);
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

/**
 * BF84 · Rank Algorithm #29: a Captain voided at settle scores 0, and the
 * other Captain is scored as a win against that 0, even with 0 points of
 * their own (before BF84 a 0–0 void was a draw).
 */
describe('planMatch Drift Duel against a voided Captain (BF84, RA #29)', () => {
  const voided = (n: number, points: number): SlotScore => ({
    ...slot(n, points),
    voided: true,
  });

  it('0–0 with the other Captain voided: a win, not a draw', () => {
    const plan = planMatch(
      duelMatch([null, null]),
      [voided(0, 0), slot(1, 0)],
      50,
    );
    expect(plan.participants.find((p) => p.slot === 1)).toMatchObject({
      outcome: 'win',
      position: 1,
      draw: false,
      rewardExit: 'completed',
    });
    expect(plan.participants.find((p) => p.slot === 0)).toMatchObject({
      outcome: 'loss',
      position: 2,
      draw: false,
    });
    expect(plan.draw).toBe(false);
    expect(plan.positions.get(1)).toBe(1);
    expect(plan.positions.get(0)).toBe(2);
  });

  it('the voided Captain had more points: still the other Captain wins', () => {
    const plan = planMatch(
      duelMatch([null, null]),
      [voided(0, 9_000), slot(1, 0)],
      50,
    );
    expect(plan.points.get(0)).toBe(0);
    expect(plan.participants.find((p) => p.slot === 1)!.outcome).toBe('win');
    expect(plan.participants.find((p) => p.slot === 0)!.outcome).toBe('loss');
  });

  it('a Captain who quit still loses against a voided one (the quit penalty stays)', () => {
    const plan = planMatch(
      duelMatch([null, ParticipantExit.QUIT]),
      [voided(0, 0), slot(1, 0)],
      50,
    );
    expect(plan.participants.find((p) => p.slot === 1)).toMatchObject({
      outcome: 'loss',
      rewardExit: 'quit',
    });
  });

  it('both voided: unchanged, both 0, a draw', () => {
    const plan = planMatch(
      duelMatch([null, null]),
      [voided(0, 500), voided(1, 0)],
      50,
    );
    expect(plan.participants.every((p) => p.outcome === 'draw')).toBe(true);
  });

  it('nobody voided: 0–0 is still a draw', () => {
    const plan = planMatch(
      duelMatch([null, null]),
      [slot(0, 0), slot(1, 0)],
      50,
    );
    expect(plan.participants.every((p) => p.draw)).toBe(true);
  });
});

/**
 * BF22 · Rank #4: the −20 RXP is for no return within 90 s. A Captain who
 * dropped, rejoined in time and raced to the end finishes like anyone else
 * (exit finished: completed, a normal result, Base pay); only a Captain with
 * no rejoin (exit disconnected) gets the disconnect result.
 */
describe('planMatch Drift Duel: penalty only without a rejoin (BF22, Rank #4)', () => {
  it('dropped at 60 s, back at 100 s, raced to the end: completed, a normal win / loss', () => {
    const match = duelMatch([null, null]);
    const p0 = match.participants[0] as unknown as {
      rejoins: { at: Date; tick: number }[];
      exit: ParticipantExit | null;
    };
    p0.rejoins = [
      { at: new Date(match.startedAt!.getTime() + 100_000), tick: 2_000 },
    ];
    p0.exit = ParticipantExit.FINISHED;
    const plan = planMatch(match, [slot(0, 3_000), slot(1, 2_000)], 50);
    expect(plan.participants.find((p) => p.slot === 0)).toMatchObject({
      outcome: 'win',
      rewardExit: 'completed',
      outTick: null,
    });
    expect(plan.participants.find((p) => p.slot === 1)).toMatchObject({
      outcome: 'loss',
      rewardExit: 'completed',
    });
  });

  it('no return within 90 s: the disconnect result and the opponent wins, even when ahead on points', () => {
    // Dropped at 20 s: the 90 s ran out at 110 s, before the 120 s end
    // (a drop at 60 s ends inside the 90 s: no penalty, BF33).
    const plan = planMatch(
      duelMatch([ParticipantExit.DISCONNECTED, null], 20),
      [slot(0, 9_000), slot(1, 100)],
      50,
    );
    expect(plan.participants.find((p) => p.slot === 0)).toMatchObject({
      outcome: 'loss',
      rewardExit: 'disconnect',
      outTick: 20 * 20,
    });
    expect(plan.participants.find((p) => p.slot === 1)!.outcome).toBe('win');
  });

  it('BF49 TC-830: the race ended early inside the leaver\'s 90 s (dropped at 60 s, ended at 75 s): both completed, decided on points, nobody quit', () => {
    const ended = (aPts: number, bPts: number) => {
      const match = duelMatch(
        [ParticipantExit.FINISHED, ParticipantExit.DISCONNECTED],
        60,
      );
      (match as unknown as { endedAt: Date }).endedAt = new Date(
        match.startedAt!.getTime() + 75_000,
      );
      return planMatch(match, [slot(0, aPts), slot(1, bPts)], 50);
    };
    const stayerAhead = ended(3_000, 2_000);
    expect(stayerAhead.participants.find((p) => p.slot === 0)).toMatchObject({
      outcome: 'win',
      rewardExit: 'completed',
    });
    expect(stayerAhead.participants.find((p) => p.slot === 1)).toMatchObject({
      outcome: 'loss',
      rewardExit: 'completed',
      outTick: null,
    });
    const leaverAhead = ended(1_000, 2_000);
    expect(leaverAhead.participants.find((p) => p.slot === 0)).toMatchObject({
      outcome: 'loss',
      rewardExit: 'completed',
    });
    expect(leaverAhead.participants.find((p) => p.slot === 1)!.outcome).toBe(
      'win',
    );
  });
});

/**
 * BF28 · Elimination #21 (Ashish §55 #6): a quitter takes the lowest open
 * position at the moment of leaving; a disconnect takes it when the 90 s
 * rejoin window runs out without a reconnect. RXP / Base pay follow Rules
 * #7 / #12 (the exit stays a quit / disconnect).
 */
describe('planMatch Elimination leaver position (BF28, Elimination #21)', () => {
  const T0 = new Date('2026-11-03T10:00:00.000Z');
  const SEC = 20; // ticks per second
  // 4 windows of 60 s: cuts at 60 / 120 / 180 / 240 s.
  const WINDOWS = [1, 2, 3, 4].map((w) => ({
    window: w,
    start_tick: (w - 1) * 60 * SEC,
    end_tick: w * 60 * SEC,
  }));

  /** Slot 0 leaves (`exit`) at `leaveS`; the others race to the end. */
  function elimMatch(exit: ParticipantExit, leaveS: number): MatchRow {
    const at = new Date(T0.getTime() + leaveS * 1000);
    return {
      mode: GameModeCode.ELIMINATION,
      startedAt: T0,
      endsAt: new Date(T0.getTime() + 240_000),
      durationS: 240,
      windows: WINDOWS,
      bots: [],
      participants: [0, 1, 2, 3, 4].map((slot) => ({
        ticketId: `t${slot}`,
        slot,
        exit: slot === 0 ? exit : null,
        exitAt: slot === 0 ? at : null,
        lastSeenAt: slot === 0 ? at : new Date(T0.getTime() + 240_000),
      })),
    } as unknown as MatchRow;
  }

  /** Window scores (points) per window; drifts empty (stats come from windows). */
  function elimSlot(n: number, perWindow: number[]): SlotScore {
    return {
      slot: n,
      ticketId: `t${n}`,
      voided: false,
      score: {
        stats: {
          drift_points: perWindow.reduce((a, b) => a + b, 0),
          longest_drift_ms: 0,
          peak_drift_speed_dkmh: 0,
          best_single_drift: 0,
          drift_count: 0,
          drift_ms: 0,
          active_ms: 240_000,
        },
        drifts: [],
        windows: perWindow.map((p, i) => ({
          window: i + 1,
          points_q: p * 4,
        })),
      } as unknown as ScoreResult,
    };
  }

  // Window 1: slot 0 leads before leaving; slot 4 is the lowest (cut 5th at 60 s).
  const slots = () => [
    elimSlot(0, [1_000, 0, 0, 0]),
    elimSlot(1, [900, 900, 900, 900]),
    elimSlot(2, [800, 800, 800, 800]),
    elimSlot(3, [700, 700, 700, 700]),
    elimSlot(4, [100, 100, 100, 100]),
  ];
  const me = (plan: ReturnType<typeof planMatch>) =>
    plan.participants.find((p) => p.slot === 0)!;

  it('a quit at 20 s takes the lowest open position at that moment: 5th', () => {
    const plan = planMatch(elimMatch(ParticipantExit.QUIT, 20), slots(), 50);
    expect(me(plan)).toMatchObject({ position: 5, rewardExit: 'quit' });
    expect(me(plan).placement).toMatchObject({
      reason: 'left',
      outTick: 20 * SEC,
      aliveAtLeave: 5,
    });
  });

  it('a disconnect at 20 s takes its position when the 90 s run out (110 s): 4th, after the 60 s cut', () => {
    const plan = planMatch(
      elimMatch(ParticipantExit.DISCONNECTED, 20),
      slots(),
      50,
    );
    expect(me(plan)).toMatchObject({ position: 4, rewardExit: 'disconnect' });
    expect(me(plan).placement).toMatchObject({
      reason: 'left',
      outTick: 110 * SEC,
      aliveAtLeave: 4,
    });
    // Slot 4 was cut 5th at the first window, before the 90 s ran out.
    expect(plan.positions.get(4)).toBe(5);
  });

  it('a disconnect cut inside its 90 s is placed by the cut; still a disconnect for Base pay / RXP', () => {
    const lowFirst = slots();
    lowFirst[0] = elimSlot(0, [50, 0, 0, 0]);
    const plan = planMatch(
      elimMatch(ParticipantExit.DISCONNECTED, 50),
      lowFirst,
      50,
    );
    expect(me(plan)).toMatchObject({ position: 5, rewardExit: 'disconnect' });
    expect(me(plan).placement).toMatchObject({
      reason: 'cut',
      outTick: 60 * SEC,
    });
  });

  it('a disconnect after being cut keeps the cut position and completes the match (R7, R12)', () => {
    const lowFirst = slots();
    lowFirst[0] = elimSlot(0, [50, 0, 0, 0]);
    const plan = planMatch(
      elimMatch(ParticipantExit.DISCONNECTED, 70),
      lowFirst,
      50,
    );
    expect(me(plan)).toMatchObject({ position: 5, rewardExit: 'completed' });
  });
});
