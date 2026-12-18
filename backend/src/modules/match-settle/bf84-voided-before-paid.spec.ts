import { Types } from 'mongoose';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import type { ScoreResult } from '@/modules/scoring/scoring.types';
import { MatchSettleService } from './match-settle.service';
import { planMatch, type SlotScore } from './settle-plan';

/**
 * BF84 round 2 · Statistics & History #13 (Anti-Cheat #12, Ashish
 * 2026-12-18): a Drift Duel result voided at settle was never paid. That
 * Captain's Match History row reads NOT COUNTED (`voided`, nothing in it) and
 * no NT-040 goes out (match-reversal.service.spec); the other Captain's row
 * is the corrected win against 0 (Rank Algorithm #29), also at 0–0.
 */
const T0 = new Date('2027-01-08T10:00:00.000Z');
const NOW = new Date('2027-01-08T10:03:00.000Z');
const MATCH = new Types.ObjectId();
const USERS = [new Types.ObjectId(), new Types.ObjectId()];
const [VOIDED, OTHER] = USERS.map(String);

function scoreOf(points: number): ScoreResult {
  return {
    stats: {
      drift_points: points,
      longest_drift_ms: 4_000,
      peak_drift_speed_dkmh: 1_250,
      best_single_drift: points,
      drift_count: points ? 1 : 0,
      drift_ms: 4_000,
      active_ms: 120_000,
    },
    drifts: [],
    windows: [],
  } as unknown as ScoreResult;
}

function duel(): MatchRow {
  const end = new Date(T0.getTime() + 120_000);
  return {
    _id: MATCH,
    mode: GameModeCode.DRIFT_DUEL,
    roomKind: 'matchmaking',
    startedAt: T0,
    endsAt: end,
    endedAt: end,
    durationS: 120,
    windows: [],
    participants: [0, 1].map((slot) => ({
      ticketId: `t${slot}`,
      slot,
      userId: USERS[slot],
      exit: null,
      exitAt: null,
      lastSeenAt: end,
    })),
  } as unknown as MatchRow;
}

/** Plans the Duel and writes both history rows, as the HISTORY step does. */
async function settle(points: [number, number], voided: [boolean, boolean]) {
  const match = duel();
  const slots: SlotScore[] = [0, 1].map((slot) => ({
    slot,
    ticketId: `t${slot}`,
    voided: voided[slot],
    score: scoreOf(points[slot]),
  }));
  const plan = planMatch(match, slots, 50);
  const order: string[] = [];
  const playerData = {
    recordServerRow: jest.fn(
      async (userId: string, _m: string, _row: object) => {
        order.push(`row ${userId}`);
      },
    ),
    markVoided: jest.fn(async (userId: string, _m: string) => {
      order.push(`voided ${userId}`);
    }),
  };
  const svc = Object.create(MatchSettleService.prototype) as Record<
    string,
    any
  >;
  Object.assign(svc, {
    clock: { now: () => NOW },
    history: { recordServerMatch: jest.fn(async () => undefined) },
    playerData,
  });
  for (const p of match.participants) {
    const me = plan.participants.find((x) => x.slot === p.slot)!;
    // A voided result is never paid: nothing was granted.
    const paid = !voided[p.slot];
    await svc.writeHistory(
      { match, gameModeId: 'gm' },
      p,
      me,
      {
        standings: [],
        lxp: { granted: paid ? 40 : 0 },
        rc: { granted: paid ? 18 : 0 },
        rxp: paid ? { total: 45 } : null,
      },
      voided[p.slot],
    );
  }
  const rowOf = (userId: string) =>
    playerData.recordServerRow.mock.calls.find((c) => c[0] === userId)![2];
  return { plan, order, playerData, rowOf };
}

describe('BF84 · a Drift Duel voided at settle, before it was paid', () => {
  it('the voided Captain’s row is marked NOT COUNTED after it is written; the other’s is the win', async () => {
    const t = await settle([7_000, 3_000], [true, false]);
    expect(t.order).toEqual([
      `row ${VOIDED}`,
      `voided ${VOIDED}`,
      `row ${OTHER}`,
    ]);
    expect(t.playerData.markVoided).toHaveBeenCalledTimes(1);
    expect(t.playerData.markVoided).toHaveBeenCalledWith(VOIDED, String(MATCH));
    expect(t.plan.participants.find((p) => p.slot === 1)!.outcome).toBe('win');
    expect(t.rowOf(OTHER)).toMatchObject({
      position: 1,
      isDraw: false,
      xp: 40,
      coins: 18,
      rankXP: 45,
    });
    expect(t.rowOf(OTHER)).not.toHaveProperty('voided');
  });

  it('0–0: the other Captain still wins against 0 (Rank Algorithm #29), not a draw', async () => {
    const t = await settle([0, 0], [true, false]);
    expect(t.playerData.markVoided).toHaveBeenCalledWith(VOIDED, String(MATCH));
    expect(t.rowOf(OTHER)).toMatchObject({ position: 1, isDraw: false });
  });

  it('nothing voided: no row is marked', async () => {
    const t = await settle([7_000, 3_000], [false, false]);
    expect(t.playerData.markVoided).not.toHaveBeenCalled();
    expect(t.order).toEqual([`row ${VOIDED}`, `row ${OTHER}`]);
  });
});
