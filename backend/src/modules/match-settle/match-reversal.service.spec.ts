import { Types } from 'mongoose';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { cumulativeLxp } from '@/modules/playerlevel/level-curve';
import {
  boardRankXp,
  MatchReversalService,
  ReversalPart,
  type ReversalInput,
} from './match-reversal.service';

/**
 * BF69 (Anti-Cheat #12): a match voided after it was paid is taken back as if
 * it never happened. The ladder maths, the ledger step and each store's guard
 * have their own specs; this one holds what is taken, from where, and that a
 * failed part is named and finished by the next call.
 */
const USER = new Types.ObjectId();
const MATCH = new Types.ObjectId();
const PAID_AT = new Date('2026-12-16T09:00:00Z');
const NOW = new Date('2026-12-16T12:00:00Z');
const { FURSAN, AMEER } = PlayerRankNo;

const RXP = {
  total: 45,
  lines: [{ id: 'PLACEMENT', rxp: 45 }],
  before: { rank: 'fursan', sub_tier: 3, rank_xp: 730 },
  after: { rank: 'ameer', sub_tier: 1, rank_xp: 0 },
};

type Over = {
  mode?: string;
  ranked?: boolean;
  settlement?: Record<string, unknown> | null;
  rc?: number;
  lxp?: number;
  clubRc?: number;
  /** Ledger rows of a correction (BF73). */
  corrected?: { RC: number; LXP: number };
  rc_taken?: number;
  now?: Date;
};

function setup(o: Over = {}) {
  const mode = o.mode ?? 'drift_duel';
  const match = {
    _id: MATCH,
    mode,
    ranked: o.ranked ?? true,
    startedAt: PAID_AT,
    endedAt: PAID_AT,
    participants: [
      {
        slot: 1,
        userId: USER,
        settlement:
          o.settlement === undefined
            ? {
                state: 'voided',
                paid: true,
                settledAt: PAID_AT,
                steps: ['rank', 'crew_exp'],
                rankBefore: { seasonId: 7 },
                result: { exp: { final: 93 }, rxp: RXP },
              }
            : o.settlement,
      },
    ],
  };
  const order: string[] = [];
  const step = (name: string, value?: unknown) =>
    jest.fn(async () => {
      order.push(name);
      return value;
    });
  const wallet = {
    findTransactionByIdempotencyKey: jest.fn(async (key: string) => {
      const corrected = /:(RC|LXP):corrected$/.exec(key);
      const amount = corrected
        ? o.corrected?.[corrected[1] as 'RC' | 'LXP']
        : key.endsWith(':RC')
          ? (o.rc ?? 28)
          : (o.lxp ?? 93);
      return amount ? { amount } : null;
    }),
    clubPrizesOfMatch: jest.fn(async () => o.clubRc ?? 0),
    takeBack: jest.fn(async (p: { asset: string; owed: number }) => {
      order.push(p.asset);
      const taken = p.asset === 'RC' ? (o.rc_taken ?? p.owed) : p.owed;
      const before = cumulativeLxp(5) + 20;
      return taken
        ? { taken, balanceBefore: before, balanceAfter: before - taken }
        : { taken, balanceBefore: null, balanceAfter: null };
    }),
  };
  const users = {
    lowerLevelToXp: step('level'),
    findLeanById: jest.fn(
      async (): Promise<{ _id: Types.ObjectId } | null> => ({ _id: USER }),
    ),
  };
  const inbox = { write: step('message', { id: 'm1', created: true }) };
  const rankProgression = {
    reverseMatch: step('rxp', {
      matchId: String(MATCH),
      paid: 20,
      taken: 20,
      floorRank: FURSAN,
      from: { rank: AMEER, subTier: 1, rankXp: 5 },
      to: { rank: FURSAN, subTier: 3, rankXp: 735 },
      paidAt: PAID_AT,
      at: NOW,
    }),
  };
  const rankStates = {
    currentSeasonId: jest.fn(async (at?: Date) => (at ? 7 : 7)),
  };
  const leaderboards = { takeBackRankXp: step('boards') };
  const ladderBoards = {
    clearSnapshots: jest.fn(() => void order.push('snapshots')),
  };
  const crew = { takeBackMatchExp: step('crew exp', 93) };
  const crewScores = { addMatchRankXp: step('crew score') };
  const playerData = { markVoided: step('history') };
  const trainingBests = { replace: step('training best') };
  const best = { points: 8000, matchId: new Types.ObjectId() };
  const matches = {
    findById: jest.fn(async () => match),
    bestTrainingDrift: jest.fn(async () => best),
  };
  const now = () => o.now ?? NOW;
  const svc = new MatchReversalService(
    matches as never,
    wallet as never,
    users as never,
    rankStates as never,
    rankProgression as never,
    leaderboards as never,
    ladderBoards as never,
    { findByCode: async () => ({ _id: 'gm' }) } as never,
    crew as never,
    crewScores as never,
    playerData as never,
    trainingBests as never,
    {
      now,
      dayKey: (d: Date = now()) => d.toISOString().slice(0, 10),
      weekKey: (d: Date = now()) => d.toISOString().slice(0, 7),
    } as never,
    inbox as never,
  );
  Object.assign(svc, { logger: { error: jest.fn() } });
  const input = (prior: ReversalInput['prior'] = null): ReversalInput => ({
    matchId: String(MATCH),
    userId: String(USER),
    slot: 1,
    flagId: 'flag1',
    prior,
    suspended: false,
  });
  return {
    svc,
    input,
    order,
    best,
    matches,
    wallet,
    users,
    rankProgression,
    rankStates,
    leaderboards,
    crew,
    crewScores,
    playerData,
    trainingBests,
    inbox,
  };
}

describe('MatchReversalService (BF69)', () => {
  it('takes back RC, LXP, RXP and EXP; level, rank and boards are in the result', async () => {
    const t = setup();
    const r = await t.svc.reverse(t.input());
    expect(r).toEqual({
      rcOwed: 28,
      rcTaken: 28,
      lxpOwed: 93,
      lxpTaken: 93,
      levelBefore: 5,
      levelAfter: 4,
      rxpOwed: 20,
      rxpTaken: 20,
      rxpReturned: 0,
      expOwed: 93,
      expTaken: 93,
      seasonId: 7,
      rankBefore: { rank: AMEER, subTier: 1, rankXp: 5 },
      rankAfter: { rank: FURSAN, subTier: 3, rankXp: 735 },
      at: NOW,
      pending: [],
    });
    // the board snapshots and the Crew score read the rank and the voided row
    expect(t.order).toEqual([
      'RC',
      'LXP',
      'level',
      'rxp',
      'boards',
      'crew exp',
      'history',
      'snapshots',
      'crew score',
      'message',
    ]);
  });

  it('the RXP goes from the season of the match, worked out from its saved ladder', async () => {
    const t = setup();
    await t.svc.reverse(t.input());
    expect(t.rankProgression.reverseMatch).toHaveBeenCalledWith(
      String(USER),
      7,
      {
        matchId: String(MATCH),
        before: { rank: FURSAN, subTier: 3, rankXp: 730 },
        after: { rank: AMEER, subTier: 1, rankXp: 0 },
        paidAt: PAID_AT,
        at: NOW,
      },
    );
  });

  it('a held match changes nothing: it is not decided yet', async () => {
    for (const settlement of [
      { state: 'held', paid: false, steps: [] },
      null,
    ]) {
      const t = setup({ settlement, rc: 0, lxp: 0 });
      expect(await t.svc.reverse(t.input())).toBeNull();
      expect(t.order).toEqual([]);
    }
  });

  describe('BF84: voided before it was paid (Statistics & History #13)', () => {
    const neverPaid = {
      state: 'voided',
      paid: false,
      steps: [],
      result: { exp: { final: 0 } },
    };

    it('only the Match History row is marked: nothing goes back, no NT-040', async () => {
      const t = setup({ settlement: neverPaid, rc: 0, lxp: 0 });
      expect(await t.svc.reverse(t.input())).toBeNull();
      expect(t.order).toEqual(['history']);
      expect(t.playerData.markVoided).toHaveBeenCalledWith(
        String(USER),
        String(MATCH),
      );
      expect(t.wallet.takeBack).not.toHaveBeenCalled();
      expect(t.rankProgression.reverseMatch).not.toHaveBeenCalled();
      expect(t.inbox.write).not.toHaveBeenCalled();
    });

    it('a mark that failed is pending, and the next call (Reclaim) finishes it', async () => {
      const t = setup({ settlement: neverPaid, rc: 0, lxp: 0 });
      t.playerData.markVoided.mockRejectedValueOnce(new Error('mongo'));
      const first = await t.svc.reverse(t.input());
      expect(first).toMatchObject({
        rcOwed: 0,
        rcTaken: 0,
        lxpOwed: 0,
        lxpTaken: 0,
        pending: [ReversalPart.HISTORY],
      });
      const again = await t.svc.reverse(t.input(first));
      expect(again).toMatchObject({ rcOwed: 0, pending: [] });
      expect(t.playerData.markVoided).toHaveBeenCalledTimes(2);
      expect(t.wallet.takeBack).not.toHaveBeenCalled();
      expect(t.inbox.write).not.toHaveBeenCalled();
    });
  });

  it('settle died before `paid` was saved: what the ledger paid still goes back', async () => {
    const t = setup({
      settlement: { state: 'voided', paid: false, steps: [] },
      lxp: 0,
    });
    const r = await t.svc.reverse(t.input());
    expect(r).toMatchObject({ rcOwed: 28, rcTaken: 28, lxpOwed: 0 });
    // BF84: the row reads NOT COUNTED too (Statistics & History #13).
    expect(t.order).toEqual(['RC', 'LXP', 'history', 'message']);
  });

  it('spent RC: takes what is there, and the next call asks only for the rest', async () => {
    const t = setup({ rc_taken: 10 });
    const first = await t.svc.reverse(t.input());
    expect(first).toMatchObject({ rcOwed: 28, rcTaken: 10 });
    await t.svc.reverse(t.input(first));
    expect(t.wallet.takeBack).toHaveBeenCalledWith(
      expect.objectContaining({ asset: 'RC', owed: 28, taken: 10 }),
    );
  });

  it('a repeat after the Captain left the Crew keeps the EXP an earlier call took', async () => {
    const t = setup();
    const first = await t.svc.reverse(t.input());
    t.crew.takeBackMatchExp.mockResolvedValueOnce(0);
    expect(await t.svc.reverse(t.input(first))).toMatchObject({
      expOwed: 93,
      expTaken: 93,
    });
  });

  it('a part that fails does not stop the others, is named, and the next call finishes it', async () => {
    const t = setup();
    t.rankProgression.reverseMatch.mockRejectedValueOnce(new Error('mongo'));
    t.playerData.markVoided.mockRejectedValueOnce(new Error('mongo'));
    const first = await t.svc.reverse(t.input());
    expect(first?.pending).toEqual([ReversalPart.RXP, ReversalPart.HISTORY]);
    expect(first).toMatchObject({
      rcTaken: 28,
      lxpTaken: 93,
      expTaken: 93,
      rxpTaken: 0,
    });
    expect(t.order).toContain('crew score');

    const second = await t.svc.reverse(t.input(first));
    expect(second).toMatchObject({ rxpTaken: 20, expTaken: 93, pending: [] });
  });

  it('voided RXP loss: the RXP is given back', async () => {
    const t = setup();
    t.rankProgression.reverseMatch.mockResolvedValueOnce({
      paid: -30,
      taken: -30,
      from: { rank: FURSAN, subTier: 1, rankXp: 10 },
      to: { rank: FURSAN, subTier: 1, rankXp: 40 },
    } as never);
    expect(await t.svc.reverse(t.input())).toMatchObject({
      rxpOwed: 0,
      rxpTaken: 0,
      rxpReturned: 30,
    });
  });

  it('only the board counters that still hold the match go down', async () => {
    const sameDay = setup();
    await sameDay.svc.reverse(sameDay.input());
    expect(sameDay.leaderboards.takeBackRankXp).toHaveBeenCalledWith(
      String(USER),
      'gm',
      {
        matchId: String(MATCH),
        rankXp: 45,
        still: { daily: true, weekly: true, season: true },
      },
    );
    const later = setup({ now: new Date('2027-01-02T12:00:00Z') });
    later.rankStates.currentSeasonId.mockImplementation(async (at?: Date) =>
      at ? 7 : 8,
    );
    await later.svc.reverse(later.input());
    expect(later.leaderboards.takeBackRankXp).toHaveBeenCalledWith(
      String(USER),
      'gm',
      expect.objectContaining({
        still: { daily: false, weekly: false, season: false },
      }),
    );
  });

  it('the board gave what the rank floor left of a loss', () => {
    expect(boardRankXp(RXP as never)).toBe(45);
    expect(
      boardRankXp({
        total: -30,
        lines: [
          { id: 'PLACEMENT', rxp: -30 },
          { id: 'FLOOR', rxp: 22 },
        ],
      } as never),
    ).toBe(-8);
  });

  it('Training: LXP and the All-Time Best; no rank, boards or Crew', async () => {
    const t = setup({
      mode: 'training',
      ranked: false,
      rc: 0,
      settlement: {
        state: 'voided',
        paid: true,
        settledAt: PAID_AT,
        steps: [],
        result: { exp: { final: 90 }, rxp: null },
      },
    });
    const r = await t.svc.reverse(t.input());
    expect(r).toMatchObject({
      rcOwed: 0,
      lxpTaken: 93,
      rxpOwed: 0,
      expOwed: 0,
      expTaken: 0,
    });
    expect(t.trainingBests.replace).toHaveBeenCalledWith(
      String(USER),
      MATCH,
      t.best,
    );
    expect(t.order).toEqual([
      'RC',
      'LXP',
      'level',
      'history',
      'training best',
      'snapshots',
      'message',
    ]);
  });

  it('Drift Club: the prizes of the session are its match RC', async () => {
    const t = setup({
      mode: 'drift_club',
      ranked: false,
      clubRc: 150,
      lxp: 0,
      settlement: {
        state: 'voided',
        paid: true,
        settledAt: PAID_AT,
        steps: [],
        result: { exp: null, rxp: null },
      },
    });
    const r = await t.svc.reverse(t.input());
    expect(r).toMatchObject({ rcOwed: 150, rcTaken: 150, lxpOwed: 0 });
    expect(t.users.lowerLevelToXp).not.toHaveBeenCalled();
  });

  it('BF73: a Captain an earlier void had corrected to a win gives the correction back too', async () => {
    const t = setup({
      rc: 15,
      lxp: 28,
      corrected: { RC: 4, LXP: 20 },
      settlement: {
        state: 'voided',
        paid: true,
        settledAt: PAID_AT,
        steps: ['rank', 'crew_exp'],
        rankBefore: { seasonId: 7 },
        result: { exp: { final: 48 }, rxp: RXP },
        correction: {
          from: {
            exp: { final: 28 },
            rxp: {
              total: -23,
              lines: [],
              before: { rank: 'fursan', sub_tier: 1, rank_xp: 100 },
              after: { rank: 'fursan', sub_tier: 1, rank_xp: 77 },
            },
          },
          added: { exp: 20, rc: 4, lxp: 20, rxp: 58, board: 58 },
        },
      },
    });
    expect(await t.svc.reverse(t.input())).toMatchObject({
      rcOwed: 19,
      lxpOwed: 48,
      expOwed: 48,
    });
    // the ladder from the first result; the row holds what was added to it
    expect(t.rankProgression.reverseMatch).toHaveBeenCalledWith(
      String(USER),
      7,
      expect.objectContaining({
        before: { rank: FURSAN, subTier: 1, rankXp: 100 },
        after: { rank: FURSAN, subTier: 1, rankXp: 77 },
      }),
    );
    expect(t.leaderboards.takeBackRankXp).toHaveBeenCalledWith(
      String(USER),
      'gm',
      expect.objectContaining({ rankXp: 35 }),
    );
    expect(t.crew.takeBackMatchExp).toHaveBeenCalledWith(
      String(USER),
      expect.objectContaining({ exp: 48 }),
    );
  });

  describe('BF73: NT-040 "Match not counted" to the voided Captain', () => {
    it('one message for the match, with nothing about what triggered the void', async () => {
      const t = setup();
      await t.svc.reverse(t.input());
      expect(t.inbox.write).toHaveBeenCalledTimes(1);
      expect(t.inbox.write).toHaveBeenCalledWith({
        userId: String(USER),
        type: 'match_voided',
        sourceRef: `match:${String(MATCH)}`,
      });
    });

    it('the same source on every call, so Reclaim never makes a second one', async () => {
      const t = setup();
      const first = await t.svc.reverse(t.input());
      await t.svc.reverse({ ...t.input(first), flagId: 'flag2' });
      const refs = (
        t.inbox.write.mock.calls as unknown as [{ sourceRef: string }][]
      ).map(([m]) => m.sourceRef);
      expect(new Set(refs).size).toBe(1);
    });

    it('not to a suspended Captain; the match is still taken back', async () => {
      const t = setup();
      const r = await t.svc.reverse({ ...t.input(), suspended: true });
      expect(r).toMatchObject({ rcTaken: 28, rxpTaken: 20, pending: [] });
      expect(t.inbox.write).not.toHaveBeenCalled();
    });

    it('not for a match voided before it was paid', async () => {
      const t = setup({
        settlement: { state: 'voided', paid: false, steps: [] },
        rc: 0,
        lxp: 0,
      });
      await t.svc.reverse(t.input());
      expect(t.inbox.write).not.toHaveBeenCalled();
    });

    it('not to a deleted account', async () => {
      const t = setup();
      t.users.findLeanById.mockResolvedValueOnce(null);
      expect((await t.svc.reverse(t.input()))?.pending).toEqual([]);
      expect(t.inbox.write).not.toHaveBeenCalled();
    });

    it('a message that could not be written is named, and the next call sends it', async () => {
      const t = setup();
      t.inbox.write.mockRejectedValueOnce(new Error('mongo'));
      const first = await t.svc.reverse(t.input());
      expect(first?.pending).toEqual([ReversalPart.MESSAGE]);
      const second = await t.svc.reverse(t.input(first));
      expect(second?.pending).toEqual([]);
      expect(t.inbox.write).toHaveBeenCalledTimes(2);
    });
  });
});
