import { Types } from 'mongoose';
import { cumulativeLxp } from '@/modules/playerlevel/level-curve';
import {
  DEFAULT_DRIFT_DUEL_RANK_XP,
  DEFAULT_LOW_RANK_CUSHION,
  DEFAULT_RANK_INPUT_CAPS,
  DEFAULT_RANK_LADDER,
} from '@/modules/rank-config/defaults/default-rank-config';
import { DEFAULT_REWARD_RULES } from '@/modules/score-config/defaults/default-reward-rules';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  CorrectionPart,
  MatchCorrectionService,
} from './match-correction.service';

/**
 * BF73 (Rank Algorithm #29): who is corrected, what is added and where, that a
 * failed part is named and finished by the next call with the same amounts,
 * and NT-041. The amounts themselves are in duel-correction.spec.
 */
const VOIDED = new Types.ObjectId();
const OTHER = new Types.ObjectId();
const MATCH = new Types.ObjectId();
const PAID_AT = new Date('2026-12-16T09:00:00Z');
const NOW = new Date('2026-12-16T12:00:00Z');
const { FURSAN } = PlayerRankNo;

type Any = Record<string, any>;

const fursan = (rank_xp: number) => ({ rank: 'fursan', sub_tier: 1, rank_xp });

const loss = (): Any => ({
  state: 'settled',
  paid: true,
  rewardExit: 'completed',
  outcome: 'loss',
  position: 2,
  streakAfter: 0,
  settledAt: PAID_AT,
  steps: ['rank', 'crew_exp'],
  rankBefore: { seasonId: 7 },
  result: {
    outcome: 'loss',
    position: 2,
    stats: {
      drift_points: 4_000,
      longest_drift_ms: 12_000,
      peak_drift_speed_dkmh: 940,
      best_single_drift: 0,
    },
    exp: {
      lines: [
        { id: 'DP-01', input: 4_000, exp: 18 },
        { id: 'MO-01', input: 'loss', exp: 10 },
        { id: 'MO-02', input: 0, exp: 0 },
      ],
      base: 28,
      position_multiplier_pct: 100,
      final: 28,
    },
    rc: {
      base: 15,
      from_exp: 5,
      base_pay: 10,
      from_exp_paid: 5,
      base_pay_paid: 10,
      prosperity_index: 1,
      granted: 15,
    },
    lxp: { base: 28, multiplier: 1, granted: 28 },
    rxp: {
      lines: [
        { id: 'BASE', rxp: -15 },
        { id: 'DP', rxp: -8 },
      ],
      total: -23,
      before: fursan(100),
      after: fursan(77),
      promoted: null,
    },
    standings: [
      { slot: 0, drift_points: 8_000, position: 1 },
      { slot: 1, drift_points: 4_000, position: 2 },
    ],
  },
});
/** A win that had only the +6 for a small lead: +10 is owed against 0. */
const won = (): Any => {
  const s = loss();
  Object.assign(s, { outcome: 'win', position: 1, streakAfter: 1 });
  s.result.outcome = 'win';
  s.result.rxp = {
    lines: [
      { id: 'BASE', rxp: 25 },
      { id: 'DP', rxp: 6 },
    ],
    total: 31,
    before: fursan(100),
    after: fursan(131),
    promoted: null,
  };
  return s;
};

type Over = {
  settlement?: Any | null;
  match?: Any;
  bot?: boolean;
  priorStreak?: number;
  deleted?: boolean;
};

function setup(o: Over = {}) {
  const other: Any = {
    slot: 1,
    userId: OTHER,
    ticketId: 't1',
    playSessionId: 'ps1',
    settlement: o.settlement === undefined ? loss() : o.settlement,
  };
  const match: Any = {
    _id: MATCH,
    mode: 'drift_duel',
    ranked: true,
    progression: true,
    startedAt: PAID_AT,
    endedAt: PAID_AT,
    roster: [
      { slot: 0, player_id: 'P0', rank: { rank: 'fursan', sub_tier: 1 } },
      { slot: 1, player_id: 'P1', rank: { rank: 'fursan', sub_tier: 1 } },
    ],
    participants: [
      { slot: 0, userId: VOIDED, settlement: { state: 'voided' } },
      ...(o.bot ? [] : [other]),
    ],
    ...o.match,
  };
  const order: string[] = [];
  const step = (name: string, value?: unknown) =>
    jest.fn(async (..._args: any[]): Promise<any> => {
      order.push(name);
      return value;
    });
  const matches = {
    findById: jest.fn(async () => match),
    lastSessionSettlement: jest.fn(async () =>
      o.priorStreak ? { streakAfter: o.priorStreak } : null,
    ),
    setSettlementFields: jest.fn(async (_m: unknown, _t: string, f: Any) => {
      order.push('saved');
      Object.assign(other.settlement, structuredClone(f));
    }),
  };
  const ledger = new Map<string, Any>();
  const before = cumulativeLxp(5) - 10;
  const wallet = {
    grant: jest.fn(async (p: Any) => {
      order.push(p.asset);
      const replay = ledger.has(p.idempotencyKey);
      const granted = p.atIndex?.granted ?? p.amount;
      ledger.set(p.idempotencyKey, {
        balanceBefore: before,
        balanceAfter: before + granted,
      });
      return { granted, idempotentReplay: replay };
    }),
    findTransactionByIdempotencyKey: jest.fn(
      async (k: string) => ledger.get(k) ?? null,
    ),
  };
  const users = {
    findLeanById: jest.fn(async () => (o.deleted ? null : { _id: OTHER })),
    applyLevelUpsAfterXpGrant: step('level'),
  };
  const rankProgression = {
    correctMatch: step('rxp', {
      matchId: String(MATCH),
      added: 58,
      from: { rank: FURSAN, subTier: 1, rankXp: 77 },
      to: { rank: FURSAN, subTier: 1, rankXp: 135 },
      at: NOW,
    }),
  };
  const leaderboards = { addCorrectedRankXp: step('boards') };
  const crew = {
    addCorrectedMatchExp: jest.fn(async (_u: string, m: Any) => {
      order.push('crew exp');
      return m.exp as number;
    }),
  };
  const crewScores = { addMatchRankXp: step('crew score') };
  const playerData = { markCorrectedWin: step('history') };
  const history = { zeroOpponent: step('scoreboard') };
  const inbox = { write: step('message', { id: 'm', created: true }) };
  const svc = new MatchCorrectionService(
    matches as never,
    wallet as never,
    users as never,
    { currentSeasonId: async () => 7 } as never,
    rankProgression as never,
    {
      getActive: async () => ({
        ladder: DEFAULT_RANK_LADDER,
        driftDuel: DEFAULT_DRIFT_DUEL_RANK_XP,
        inputCaps: DEFAULT_RANK_INPUT_CAPS,
        lowRankCushion: DEFAULT_LOW_RANK_CUSHION,
      }),
    } as never,
    { getRewardRules: async () => DEFAULT_REWARD_RULES.drift_duel } as never,
    leaderboards as never,
    { clearSnapshots: () => void order.push('snapshots') } as never,
    { findByCode: async () => ({ _id: 'gm' }) } as never,
    crew as never,
    crewScores as never,
    playerData as never,
    history as never,
    { now: () => NOW, dayKey: () => 'd', weekKey: () => 'w' } as never,
    inbox as never,
  );
  Object.assign(svc, { logger: { error: jest.fn() } });
  return {
    run: () => svc.correct({ matchId: String(MATCH), voidedSlot: 0 }),
    other,
    order,
    wallet,
    rankProgression,
    crew,
    playerData,
    history,
    inbox,
  };
}

describe('MatchCorrectionService (BF73, Rank Algorithm #29)', () => {
  it('a Captain who lost: the missing RC, EXP, LXP and RXP are added, then NT-041', async () => {
    const t = setup();
    // 18 + 30 = 48 EXP: 9 − 5 = 4 RC, 20 LXP; RXP −23 → 25 + 10
    expect(await t.run()).toEqual({
      userId: OTHER,
      outcomeBefore: 'loss',
      rcAdded: 4,
      lxpAdded: 20,
      expAdded: 20,
      rxpAdded: 58,
      levelBefore: 4,
      levelAfter: 5,
      seasonId: 7,
      rankBefore: { rank: FURSAN, subTier: 1, rankXp: 77 },
      rankAfter: { rank: FURSAN, subTier: 1, rankXp: 135 },
      messageSent: true,
      at: NOW,
      pending: [],
    });
    // the plan is saved before anything is paid; the message comes last
    expect(t.order).toEqual([
      'saved',
      'RC',
      'LXP',
      'level',
      'rxp',
      'boards',
      'crew exp',
      'saved',
      'history',
      'scoreboard',
      'snapshots',
      'crew score',
      'message',
    ]);
  });

  it('RC is added at the index the match was paid with, next to the first grant', async () => {
    const t = setup();
    await t.run();
    expect(t.wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        asset: 'RC',
        source: 'match',
        amount: 4,
        atIndex: { index: 1, granted: 4 },
        idempotencyKey: `m:${String(MATCH)}:${String(OTHER)}:RC:corrected`,
      }),
    );
  });

  it('the result, Match History and Statistics show the win', async () => {
    const t = setup();
    await t.run();
    expect(t.other.settlement).toMatchObject({
      outcome: 'win',
      position: 1,
      streakAfter: 1,
      result: {
        outcome: 'win',
        exp: { final: 48 },
        rc: { granted: 19 },
        lxp: { granted: 48 },
        rxp: { total: 35 },
      },
      correction: {
        from: { outcome: 'loss', position: 2, rc: { granted: 15 } },
        added: { rc: 4, lxp: 20, exp: 20, rxp: 58, board: 58 },
      },
    });
    expect(t.playerData.markCorrectedWin).toHaveBeenCalledWith(
      String(OTHER),
      String(MATCH),
      { xp: 48, coins: 19, rankXP: 35 },
    );
    expect(t.history.zeroOpponent).toHaveBeenCalledWith(String(MATCH), 'P1');
  });

  it('the win counts in the streak of that play session', async () => {
    const t = setup({ priorStreak: 2 });
    await t.run();
    expect(t.other.settlement.streakAfter).toBe(3);
    expect(t.other.settlement.result.exp.final).toBe(18 + 30 + 10);
  });

  it('the RXP goes to the season of the match, with the time it paid (BF84: the floor of a later void)', async () => {
    const t = setup();
    await t.run();
    expect(t.rankProgression.correctMatch).toHaveBeenCalledWith(
      String(OTHER),
      7,
      { matchId: String(MATCH), add: 58, paidAt: PAID_AT, at: NOW },
    );
  });

  it('Crew EXP only when the match had given it', async () => {
    const t = setup({ settlement: { ...loss(), steps: ['rank'] } });
    await t.run();
    expect(t.crew.addCorrectedMatchExp).not.toHaveBeenCalled();
  });

  it('a Captain who had won gets the missing RXP and no message', async () => {
    const t = setup({ settlement: won() });
    t.rankProgression.correctMatch.mockResolvedValueOnce({
      added: 4,
      from: { rank: FURSAN, subTier: 1, rankXp: 131 },
      to: { rank: FURSAN, subTier: 1, rankXp: 135 },
    });
    expect(await t.run()).toMatchObject({
      outcomeBefore: 'win',
      rcAdded: 0,
      lxpAdded: 0,
      expAdded: 0,
      rxpAdded: 4,
      messageSent: false,
      pending: [],
    });
    expect(t.wallet.grant).not.toHaveBeenCalled();
    expect(t.inbox.write).not.toHaveBeenCalled();
  });

  describe('nobody to correct', () => {
    const none = async (o: Over) => {
      const t = setup(o);
      expect(await t.run()).toBeNull();
      expect(t.order).toEqual([]);
    };
    it('a bot', () => none({ bot: true }));
    it('Elimination and Drift Club', async () => {
      await none({ match: { mode: 'elimination' } });
      await none({ match: { mode: 'drift_club' } });
    });
    it('a Custom Room (no rewards)', () =>
      none({ match: { progression: false } }));
    it('a Captain who quit or disconnected keeps the penalty', async () => {
      await none({ settlement: { ...loss(), rewardExit: 'quit' } });
      await none({ settlement: { ...loss(), rewardExit: 'disconnect' } });
    });
    it('a result that is void, on hold or was never paid', async () => {
      await none({ settlement: { ...loss(), state: 'voided' } });
      await none({ settlement: { ...loss(), state: 'held', paid: false } });
      await none({ settlement: { ...loss(), paid: false } });
    });
    it('a deleted account', () => none({ deleted: true }));
  });

  it('still settling: named as pending, so Reclaim corrects it later', async () => {
    for (const settlement of [null, { ...loss(), state: 'settling' }]) {
      const t = setup({ settlement });
      expect(await t.run()).toMatchObject({
        outcomeBefore: null,
        pending: [CorrectionPart.SETTLING],
      });
      expect(t.order).toEqual([]);
    }
  });

  it('a repeat adds nothing new and works with the saved amounts', async () => {
    const t = setup();
    const first = await t.run();
    const saved = structuredClone(t.other.settlement);
    const keys = () =>
      t.wallet.grant.mock.calls.map(([p]) => [p.idempotencyKey, p.amount]);
    const paid = keys();
    expect(await t.run()).toEqual(first);
    expect(t.other.settlement).toEqual(saved);
    expect(keys()).toEqual([...paid, ...paid]); // the same keys: ledger replays
    expect(new Set(t.inbox.write.mock.calls.map(([m]) => m.sourceRef))).toEqual(
      new Set([`match:${String(MATCH)}`]),
    );
  });

  it('a repeat after they left the Crew keeps the EXP an earlier call added', async () => {
    const t = setup();
    await t.run();
    t.crew.addCorrectedMatchExp.mockResolvedValueOnce(0);
    await t.run();
    expect(t.other.settlement.correction.added.exp).toBe(20);
  });

  it('a part that fails stops only itself and the message; the next call finishes both', async () => {
    const t = setup();
    t.rankProgression.correctMatch.mockRejectedValueOnce(new Error('mongo'));
    expect(await t.run()).toMatchObject({
      rcAdded: 4,
      lxpAdded: 20,
      rxpAdded: 0,
      messageSent: false,
      pending: [CorrectionPart.RXP, CorrectionPart.MESSAGE],
    });
    expect(t.order).toContain('crew score');
    expect(t.inbox.write).not.toHaveBeenCalled();

    expect(await t.run()).toMatchObject({
      rcAdded: 4,
      rxpAdded: 58,
      messageSent: true,
      pending: [],
    });
    expect(t.inbox.write).toHaveBeenCalledTimes(1);
  });

  it('corrected, then voided themselves: nothing more is added', async () => {
    const t = setup();
    t.rankProgression.correctMatch.mockRejectedValueOnce(new Error('mongo'));
    await t.run();
    t.other.settlement.state = 'voided';
    t.order.length = 0;
    expect(await t.run()).toBeNull();
    expect(t.order).toEqual([]);
  });
});
