import { Types } from 'mongoose';
import { ANTI_CHEAT_LAYERS_DEFAULTS } from '@/modules/config/keys/anti-cheat-layers.schema';
import { MatchReversalService } from '@/modules/match-settle/match-reversal.service';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { WalletSource } from '@/modules/wallet/types/wallet.type';
import { WalletService } from '@/modules/wallet/wallet.service';
import { RuleId, Verdict } from '../rules/types';
import {
  AntiCheatFlagStatus,
  AntiCheatOutcome,
} from '../schemas/anti-cheat-flag.schema';
import type { AntiCheatFlagRow } from '../repositories/anti-cheat-flag.repository';
import {
  AntiCheatAdminService,
  FLAG_ALREADY_DECIDED,
  FLAG_NOT_RECLAIMABLE,
  HELD_RELEASE_NEEDS_SETTLE,
  REVERSAL_INCOMPLETE,
  SETTLEMENT_PENDING,
} from './anti-cheat-admin.service';

const STAFF = new Types.ObjectId().toHexString();
const USER = new Types.ObjectId();
const OTHER = new Types.ObjectId();
const MATCH = new Types.ObjectId();
const NOW = new Date('2026-11-30T10:00:00Z');

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as { getResponse?: () => { code?: string } }).getResponse?.()
      ?.code;
  }
}

type Debit = { amount: number; idempotencyKey?: string; source: string };

function setup(opts: {
  state?: string | null;
  status?: AntiCheatFlagStatus;
  rcGranted?: number;
  balance?: number;
  /** The match also paid RXP and EXP (a promotion to Ameer). */
  ranked?: boolean;
  reclaim?: { rcOwed: number; rcTaken: number; at: Date } | null;
}) {
  const flag: AntiCheatFlagRow = {
    _id: new Types.ObjectId(),
    matchId: MATCH,
    userId: USER,
    slot: 1,
    mode: 'drift_duel',
    level: Verdict.REVIEW,
    reasons: ['outlier'],
    findings: [{ rule: RuleId.OUTLIER, verdict: Verdict.REVIEW, detail: 'z' }],
    physicsV: 1,
    status: opts.status ?? AntiCheatFlagStatus.OPEN,
    autoClosedReason: null,
    outcome: null,
    decidedBy: null,
    decidedAt: null,
    decisionReason: null,
    suspensionId: null,
    reclaim: opts.reclaim ?? null,
    createdAt: NOW,
  };
  const state = opts.state === undefined ? 'settled' : opts.state;
  const match = {
    _id: MATCH,
    participants: [
      {
        slot: 1,
        userId: USER,
        ticketId: 't1',
        settlement:
          state === null
            ? null
            : {
                state,
                paid: state === 'settled',
                settledAt: NOW,
                steps: opts.ranked ? ['rank', 'crew_exp'] : [],
                rankBefore: opts.ranked ? { seasonId: 3 } : null,
                result: opts.ranked
                  ? {
                      exp: { final: 93 },
                      rxp: {
                        total: 45,
                        lines: [],
                        before: { rank: 'fursan', sub_tier: 3, rank_xp: 730 },
                        after: { rank: 'ameer', sub_tier: 1, rank_xp: 0 },
                      },
                    }
                  : null,
              },
      },
    ],
  };
  let balance = opts.balance ?? 1000;
  const debits: Debit[] = [];
  const flags = {
    findById: jest.fn(async () => flag),
    decide: jest.fn(
      async (
        _id: Types.ObjectId,
        from: AntiCheatFlagStatus,
        fields: Record<string, unknown>,
      ) => (flag.status === from ? { ...flag, ...fields } : null),
    ),
    restore: jest.fn(async () => undefined),
    linkSuspension: jest.fn(async () => undefined),
    setReclaim: jest.fn(async () => undefined),
    setCorrection: jest.fn(async () => undefined),
    recentOfUser: jest.fn(async () => []),
    countOpen: jest.fn(async () => 3),
    countDecidedSince: jest.fn(async (s: AntiCheatFlagStatus) =>
      s === AntiCheatFlagStatus.VOIDED
        ? 2
        : s === AntiCheatFlagStatus.SUSPENDED
          ? 1
          : 0,
    ),
    countAutoVoidedSince: jest.fn(async () => 4),
  };
  const matches = {
    findById: jest.fn(async () => match),
    setSettlementFields: jest.fn(async () => undefined),
  };
  const seen = new Map<string, { amount: number }>();
  // The real take-back steps (WalletService.takeBack) on an in-memory ledger.
  const wallet = Object.assign(Object.create(WalletService.prototype), {
    findTransactionByIdempotencyKey: jest.fn(
      async (key: string) =>
        seen.get(key) ??
        (key === `m:${String(MATCH)}:${String(USER)}:RC` && opts.rcGranted
          ? { amount: opts.rcGranted }
          : null),
    ),
    userService: { findByIdFullDoc: async () => ({ totalRc: balance }) },
    apply: jest.fn(async (p: Debit) => {
      if (p.amount > balance) throw new Error('insufficient');
      const row = {
        amount: p.amount,
        balanceBefore: balance,
        balanceAfter: balance - p.amount,
      };
      balance -= p.amount;
      debits.push(p);
      if (p.idempotencyKey) seen.set(p.idempotencyKey, row);
      return row;
    }),
  }) as { apply: jest.Mock };
  const rankProgression = {
    reverseMatch: jest.fn(async () => ({
      paid: 20,
      taken: 20,
      from: { rank: PlayerRankNo.AMEER, subTier: 1, rankXp: 5 },
      to: { rank: PlayerRankNo.FURSAN, subTier: 3, rankXp: 735 },
    })),
  };
  const suspensionId = new Types.ObjectId();
  const suspensions = {
    suspendForFlags: jest.fn(async () => ({ _id: suspensionId })),
    byId: jest.fn(async () => null),
    active: jest.fn(async (): Promise<unknown> => null),
    view: jest.fn(),
  };
  const users = {
    getProfilesByMongoUserId: jest.fn(
      async () =>
        new Map([
          [String(USER), { id: '4829105736', first_name: 'Sultan' }],
          [String(OTHER), { id: '5550001112', first_name: 'Noor' }],
        ]),
    ),
    findStaffNames: jest.fn(async () => new Map([[STAFF, 'Ops']])),
    findPlayerByPlayerId: jest.fn(async () => null),
    getPlayerIdByUserId: jest.fn(async () => '4829105736'),
  };
  const config = { get: jest.fn(async () => ANTI_CHEAT_LAYERS_DEFAULTS) };
  const audit = { record: jest.fn(async () => undefined) };
  let nowMs = NOW.getTime();
  const inbox = { write: jest.fn(async () => ({ id: 'm1', created: true })) };
  const clock = { now: () => new Date(nowMs) };
  const reversal = new MatchReversalService(
    matches as never,
    wallet as never,
    {
      lowerLevelToXp: jest.fn(),
      findLeanById: async () => ({ _id: USER }),
    } as never,
    { currentSeasonId: async () => 3 } as never,
    rankProgression as never,
    { takeBackRankXp: jest.fn() } as never,
    { clearSnapshots: jest.fn() } as never,
    { findByCode: async () => ({ _id: 'gm' }) } as never,
    { takeBackMatchExp: jest.fn(async () => 93) } as never,
    { addMatchRankXp: jest.fn() } as never,
    { markVoided: jest.fn() } as never,
    { replace: jest.fn() } as never,
    {
      now: () => new Date(nowMs),
      dayKey: () => 'd',
      weekKey: () => 'w',
    } as never,
    inbox as never,
  );
  Object.assign(reversal, { logger: { error: jest.fn() } });
  const correction = {
    correct: jest.fn(async (): Promise<Record<string, unknown> | null> => null),
  };
  const locks = new Set<string>();
  const redis = {
    tryLock: jest.fn(async (k: string) =>
      locks.has(k) ? false : Boolean(locks.add(k)),
    ),
    unlock: jest.fn(async (k: string) => locks.delete(k)),
  };
  const svc = new AntiCheatAdminService(
    flags as never,
    matches as never,
    reversal as never,
    correction as never,
    suspensions as never,
    users as never,
    config as never,
    audit as never,
    clock as never,
    redis as never,
  );
  return {
    svc,
    correction,
    locks,
    flag,
    flags,
    matches,
    wallet,
    rankProgression,
    suspensions,
    audit,
    debits,
    suspensionId,
    inbox,
    tick: (ms: number) => (nowMs += ms),
  };
}

describe('AntiCheatAdminService (BF34a #12)', () => {
  it('release: result stands, audit row with reason, no wallet or match change', async () => {
    const t = setup({});
    const res = await t.svc.release(String(t.flag._id), STAFF, ' looks fine ');
    expect(res.data.flag.status).toBe(AntiCheatFlagStatus.RELEASED);
    expect(res.data.flag.outcome).toBe(AntiCheatOutcome.RELEASE);
    expect(res.data.flag.layer).toBe('L3');
    expect(res.data.flag.confidence).toBe('low');
    expect(res.data.flag.player).toEqual({
      player_id: '4829105736',
      username: 'Sultan',
    });
    expect(t.matches.setSettlementFields).not.toHaveBeenCalled();
    expect(t.wallet.apply).not.toHaveBeenCalled();
    expect(t.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: `anti_cheat_flag:${String(t.flag._id)}`,
        reason: 'looks fine',
      }),
    );
  });

  it('row 43: the decision is also filed under the Captain (player:<Player ID>)', async () => {
    const t = setup({});
    await t.svc.release(String(t.flag._id), STAFF, 'looks fine');
    const targets = t.audit.record.mock.calls.map(
      (c) => (c as unknown as [{ target: string }])[0].target,
    );
    expect(targets).toEqual([
      `anti_cheat_flag:${String(t.flag._id)}`,
      'player:4829105736',
    ]);
    expect(t.audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        reason: 'looks fine',
        after: expect.objectContaining({
          flag_id: String(t.flag._id),
          match_id: String(t.flag.matchId),
        }),
      }),
    );
  });

  it('release of a held (unpaid) result is refused', async () => {
    const t = setup({ state: 'held' });
    expect(await codeOf(t.svc.release(String(t.flag._id), STAFF, 'r'))).toBe(
      HELD_RELEASE_NEEDS_SETTLE,
    );
    expect(t.flags.decide).not.toHaveBeenCalled();
  });

  it('a decided flag is refused (409), and a still-settling match too', async () => {
    const t = setup({ status: AntiCheatFlagStatus.RELEASED });
    expect(await codeOf(t.svc.void(String(t.flag._id), STAFF, 'r'))).toBe(
      FLAG_ALREADY_DECIDED,
    );
    const s = setup({ state: 'settling' });
    expect(await codeOf(s.svc.void(String(s.flag._id), STAFF, 'r'))).toBe(
      SETTLEMENT_PENDING,
    );
    expect(s.flags.decide).not.toHaveBeenCalled();
  });

  it('void marks the result voided and takes the match RC back through the ledger', async () => {
    const t = setup({ rcGranted: 60, balance: 500 });
    const res = await t.svc.void(String(t.flag._id), STAFF, 'bounds');
    expect(t.matches.setSettlementFields).toHaveBeenCalledWith(MATCH, 't1', {
      state: 'voided',
    });
    expect(t.debits).toEqual([
      expect.objectContaining({
        amount: 60,
        source: WalletSource.RECLAIM,
        idempotencyKey: `ac:${String(t.flag._id)}:RC:0`,
      }),
    ]);
    expect(res.data.reclaim).toEqual(
      expect.objectContaining({ rc_owed: 60, rc_taken: 60, rc_short: 0 }),
    );
    expect(res.data.flag.status).toBe(AntiCheatFlagStatus.VOIDED);
  });

  it('void of a held result: no RC was paid, nothing to take back', async () => {
    const t = setup({ state: 'held' });
    const res = await t.svc.void(String(t.flag._id), STAFF, 'r');
    expect(res.data.reclaim).toBeNull();
    expect(t.wallet.apply).not.toHaveBeenCalled();
  });

  it('reclaim caps at the balance (RC never below 0) and a retry takes only the shortfall', async () => {
    const t = setup({ rcGranted: 100, balance: 30 });
    const first = await t.svc.reclaim(String(t.flag._id), STAFF, 'farming');
    expect(first.data.reclaim).toEqual(
      expect.objectContaining({ rc_owed: 100, rc_taken: 30, rc_short: 70 }),
    );
    expect(first.data.flag.outcome).toBe(AntiCheatOutcome.RECLAIM);

    const again = setup({
      status: AntiCheatFlagStatus.VOIDED,
      rcGranted: 100,
      balance: 100,
      reclaim: { rcOwed: 100, rcTaken: 30, at: NOW },
      state: 'voided',
    });
    const res = await again.svc.reclaim(String(again.flag._id), STAFF, 'retry');
    expect(again.flags.decide).not.toHaveBeenCalled();
    expect(again.matches.setSettlementFields).not.toHaveBeenCalled();
    expect(again.debits).toEqual([
      expect.objectContaining({
        amount: 70,
        idempotencyKey: `ac:${String(again.flag._id)}:RC:30`,
      }),
    ]);
    expect(res.data.reclaim?.rc_short).toBe(0);
  });

  it('a repeated debit with the same key is a ledger replay, not a second debit', async () => {
    const t = setup({ rcGranted: 50, balance: 500 });
    await t.svc.void(String(t.flag._id), STAFF, 'r');
    // Same step again (e.g. the flag row write was lost): same key → replay.
    t.flag.status = AntiCheatFlagStatus.VOIDED;
    await t.svc.reclaim(String(t.flag._id), STAFF, 'r');
    expect(t.debits).toHaveLength(1);
  });

  describe('BF73: the other Captain of a Drift Duel', () => {
    const corrected = (over: Record<string, unknown> = {}) => ({
      userId: OTHER,
      outcomeBefore: 'loss',
      rcAdded: 6,
      lxpAdded: 30,
      expAdded: 30,
      rxpAdded: 68,
      levelBefore: 4,
      levelAfter: 5,
      seasonId: 3,
      rankBefore: { rank: PlayerRankNo.FURSAN, subTier: 1, rankXp: 79 },
      rankAfter: { rank: PlayerRankNo.FURSAN, subTier: 1, rankXp: 147 },
      messageSent: true,
      at: NOW,
      pending: [] as string[],
      ...over,
    });
    const view = {
      player: { player_id: '5550001112', username: 'Noor' },
      result_before: 'loss',
      result_after: 'win',
      rc_added: 6,
      lxp_added: 30,
      exp_added: 30,
      rxp_added: 68,
      level_before: 4,
      level_after: 5,
      season_id: 3,
      rank_before: { rank: 'fursan', sub_tier: 1, rank_xp: 79 },
      rank_after: { rank: 'fursan', sub_tier: 1, rank_xp: 147 },
      message_sent: true,
      at: NOW.toISOString(),
      pending: [],
    };
    const ways = {
      void: (t: ReturnType<typeof setup>) =>
        t.svc.void(String(t.flag._id), STAFF, 'r'),
      suspend: (t: ReturnType<typeof setup>) =>
        t.svc.suspend(String(t.flag._id), STAFF, {
          reason: 'r',
          permanent: true,
        }),
      reclaim: (t: ReturnType<typeof setup>) =>
        t.svc.reclaim(String(t.flag._id), STAFF, 'r'),
    };

    it('void, suspend and reclaim correct them after the voided Captain; it is in the answer, on the flag and in both histories', async () => {
      for (const decide of Object.values(ways)) {
        const t = setup({ rcGranted: 60 });
        t.correction.correct.mockImplementationOnce(async () => {
          expect(t.matches.setSettlementFields).toHaveBeenCalledWith(
            MATCH,
            't1',
            { state: 'voided' },
          );
          expect(t.debits).toHaveLength(1);
          return corrected();
        });
        const res = await decide(t);
        expect(t.correction.correct).toHaveBeenCalledWith({
          matchId: String(MATCH),
          voidedSlot: 1,
        });
        expect(res.data.correction).toEqual(view);
        expect(res.data.flag.correction).toEqual(view);
        expect(t.flags.setCorrection).toHaveBeenCalledWith(
          t.flag._id,
          corrected(),
        );
        const rows = (
          t.audit.record.mock.calls as unknown as [
            { target: string; after: { correction?: unknown } },
          ][]
        ).map(([r]) => [r.target, r.after.correction]);
        expect(rows).toEqual([
          [`anti_cheat_flag:${String(t.flag._id)}`, view],
          ['player:4829105736', view],
          ['player:5550001112', view],
        ]);
      }
    });

    it('a held result that was never paid: the other Captain is still corrected', async () => {
      const t = setup({ state: 'held' });
      t.correction.correct.mockResolvedValueOnce(corrected());
      const res = await t.svc.void(String(t.flag._id), STAFF, 'r');
      expect(res.data.reclaim).toBeNull();
      expect(res.data.correction).toEqual(view);
    });

    it('nobody to correct: null, no third audit row', async () => {
      const t = setup({ rcGranted: 60 });
      const res = await t.svc.void(String(t.flag._id), STAFF, 'r');
      expect(res.data.correction).toBeNull();
      expect(res.data.flag.correction).toBeNull();
      expect(t.audit.record).toHaveBeenCalledTimes(2);
    });

    it('release corrects nobody', async () => {
      const t = setup({});
      await t.svc.release(String(t.flag._id), STAFF, 'r');
      expect(t.correction.correct).not.toHaveBeenCalled();
    });

    it('a part that failed: saved, 503, and Reclaim finishes it', async () => {
      const t = setup({ rcGranted: 60 });
      const half = corrected({ rxpAdded: 0, pending: ['rxp', 'message'] });
      t.correction.correct.mockResolvedValueOnce(half);
      expect(await codeOf(t.svc.void(String(t.flag._id), STAFF, 'r'))).toBe(
        REVERSAL_INCOMPLETE,
      );
      expect(t.flags.setCorrection).toHaveBeenCalledWith(t.flag._id, half);
      t.flag.status = AntiCheatFlagStatus.VOIDED;
      t.correction.correct.mockResolvedValueOnce(corrected());
      const res = await t.svc.reclaim(String(t.flag._id), STAFF, 'finish');
      expect(res.data.correction?.pending).toEqual([]);
    });

    it('voided themselves meanwhile: the open parts are dropped, so Reclaim is not stuck', async () => {
      const t = setup({ status: AntiCheatFlagStatus.VOIDED, state: 'voided' });
      t.flag.correction = corrected({ pending: ['rxp'] }) as never;
      const res = await t.svc.reclaim(String(t.flag._id), STAFF, 'r');
      expect(res.data.correction).toBeNull();
      expect(res.data.flag.correction).toEqual(view);
      expect(t.flags.setCorrection).toHaveBeenCalledWith(
        t.flag._id,
        corrected(),
      );
    });

    it('one decision at a time per match: a second one is refused, the lock is always given back', async () => {
      for (const decide of Object.values(ways)) {
        const t = setup({ rcGranted: 60 });
        t.locks.add(`lock:anti-cheat:match:${String(MATCH)}`);
        expect(await codeOf(decide(t))).toBe(SETTLEMENT_PENDING);
        expect(t.flags.decide).not.toHaveBeenCalled();
        t.locks.clear();
        await decide(t);
        expect(t.locks.size).toBe(0);
      }
      const failed = setup({ state: 'settling' });
      await codeOf(failed.svc.void(String(failed.flag._id), STAFF, 'r'));
      expect(failed.locks.size).toBe(0);
    });
  });

  describe('BF69: the whole match is taken back', () => {
    const whole = {
      rc_owed: 60,
      rc_taken: 60,
      rc_short: 0,
      lxp_owed: 0,
      lxp_taken: 0,
      rxp_owed: 20,
      rxp_taken: 20,
      rxp_returned: 0,
      exp_owed: 93,
      exp_taken: 93,
      level_before: null,
      level_after: null,
      season_id: 3,
      rank_before: { rank: 'ameer', sub_tier: 1, rank_xp: 5 },
      rank_after: { rank: 'fursan', sub_tier: 3, rank_xp: 735 },
      pending: [],
      at: NOW.toISOString(),
    };

    it('void, suspend and reclaim do the same; amounts in the answer and in both audit rows', async () => {
      const run = {
        void: (t: ReturnType<typeof setup>) =>
          t.svc.void(String(t.flag._id), STAFF, 'r'),
        suspend: (t: ReturnType<typeof setup>) =>
          t.svc.suspend(String(t.flag._id), STAFF, {
            reason: 'r',
            permanent: true,
          }),
        reclaim: (t: ReturnType<typeof setup>) =>
          t.svc.reclaim(String(t.flag._id), STAFF, 'r'),
      };
      for (const decide of Object.values(run)) {
        const t = setup({ rcGranted: 60, ranked: true });
        const res = await decide(t);
        expect(res.data.reclaim).toEqual(whole);
        expect(res.data.flag.reclaim).toEqual(whole);
        const rows = t.audit.record.mock.calls.map(
          (call) =>
            (call as unknown as [{ after: { reclaim: unknown } }])[0].after
              .reclaim,
        );
        expect(rows).toEqual([whole, whole]);
      }
    });

    it('a part that failed: the decision and what was taken are saved, the answer says so, Reclaim finishes it', async () => {
      const t = setup({ rcGranted: 60, ranked: true });
      t.rankProgression.reverseMatch.mockRejectedValueOnce(new Error('mongo'));
      expect(await codeOf(t.svc.void(String(t.flag._id), STAFF, 'r'))).toBe(
        REVERSAL_INCOMPLETE,
      );
      expect(t.flags.setReclaim).toHaveBeenCalledWith(
        t.flag._id,
        expect.objectContaining({ rcTaken: 60, rxpTaken: 0, pending: ['rxp'] }),
      );
      expect(t.audit.record).toHaveBeenCalledTimes(2);

      t.flag.status = AntiCheatFlagStatus.VOIDED;
      t.flag.reclaim = (
        t.flags.setReclaim.mock.calls as unknown as [unknown, never][]
      )[0][1];
      const res = await t.svc.reclaim(String(t.flag._id), STAFF, 'finish');
      expect(res.data.reclaim).toEqual(whole);
      expect(t.debits).toHaveLength(1);
    });

    it('a flag decided before BF69 keeps its RC-only view', async () => {
      const t = setup({
        status: AntiCheatFlagStatus.VOIDED,
        reclaim: { rcOwed: 100, rcTaken: 30, at: NOW },
      });
      const res = await t.svc.detail(String(t.flag._id));
      expect(res.data.reclaim).toEqual({
        rc_owed: 100,
        rc_taken: 30,
        rc_short: 70,
        at: NOW.toISOString(),
      });
    });
  });

  describe('BF73: NT-040 goes to the voided Captain, not to a suspended one', () => {
    const paid = { rcGranted: 60, ranked: true };

    it('Void and Reclaim send it', async () => {
      const voided = setup(paid);
      await voided.svc.void(String(voided.flag._id), STAFF, 'r');
      expect(voided.inbox.write).toHaveBeenCalledTimes(1);

      const reclaimed = setup(paid);
      await reclaimed.svc.reclaim(String(reclaimed.flag._id), STAFF, 'r');
      expect(reclaimed.inbox.write).toHaveBeenCalledTimes(1);
    });

    it('Suspend does not, and neither does a later Reclaim on that flag', async () => {
      const t = setup(paid);
      await t.svc.suspend(String(t.flag._id), STAFF, {
        reason: 'r',
        permanent: true,
      });
      t.flag.status = AntiCheatFlagStatus.SUSPENDED;
      await t.svc.reclaim(String(t.flag._id), STAFF, 'r');
      expect(t.wallet.apply).toHaveBeenCalled();
      expect(t.inbox.write).not.toHaveBeenCalled();
    });

    it('a Captain already suspended for something else gets none', async () => {
      const t = setup(paid);
      t.suspensions.active.mockResolvedValueOnce({ _id: 's1' });
      await t.svc.void(String(t.flag._id), STAFF, 'r');
      expect(t.suspensions.active).toHaveBeenCalledWith(String(USER));
      expect(t.inbox.write).not.toHaveBeenCalled();
    });
  });

  it('reclaim on a released or auto-closed (test account) flag is refused', async () => {
    for (const status of [
      AntiCheatFlagStatus.RELEASED,
      AntiCheatFlagStatus.CLOSED,
    ]) {
      const t = setup({ status });
      expect(await codeOf(t.svc.reclaim(String(t.flag._id), STAFF, 'r'))).toBe(
        FLAG_NOT_RECLAIMABLE,
      );
    }
    const closed = setup({ status: AntiCheatFlagStatus.CLOSED });
    expect(
      await codeOf(
        closed.svc.suspend(String(closed.flag._id), STAFF, {
          reason: 'r',
          permanent: true,
        }),
      ),
    ).toBe(FLAG_ALREADY_DECIDED);
  });

  it('suspend stores the flag id on the suspension and links it back', async () => {
    const t = setup({ rcGranted: 10 });
    const res = await t.svc.suspend(String(t.flag._id), STAFF, {
      reason: 'hack signature',
      permanent: false,
      duration_days: 7,
    });
    expect(t.suspensions.suspendForFlags).toHaveBeenCalledWith(
      String(USER),
      STAFF,
      { permanent: false, duration_days: 7, note: undefined },
      [t.flag._id],
    );
    expect(t.flags.linkSuspension).toHaveBeenCalledWith(
      t.flag._id,
      t.suspensionId,
    );
    expect(res.data.flag.status).toBe(AntiCheatFlagStatus.SUSPENDED);
    expect(res.data.flag.suspension_id).toBe(String(t.suspensionId));
    expect(t.matches.setSettlementFields).toHaveBeenCalled();
    expect(res.data.reclaim?.rc_taken).toBe(10);
  });

  it('a refused suspension puts the flag back and changes nothing else', async () => {
    const t = setup({ rcGranted: 10 });
    t.suspensions.suspendForFlags.mockRejectedValueOnce(new Error('ALREADY'));
    await expect(
      t.svc.suspend(String(t.flag._id), STAFF, {
        reason: 'r',
        permanent: true,
      }),
    ).rejects.toThrow('ALREADY');
    expect(t.flags.restore).toHaveBeenCalledWith(t.flag);
    expect(t.matches.setSettlementFields).not.toHaveBeenCalled();
    expect(t.wallet.apply).not.toHaveBeenCalled();
  });

  it('counts per period are cached 60 s and cleared by a decision', async () => {
    const t = setup({});
    const a = await t.svc.counts({ days: 7 });
    expect(a.data).toEqual(
      expect.objectContaining({
        open: 3,
        voided: 2,
        suspended: 1,
        auto_voided: 4,
        period_days: 7,
      }),
    );
    await t.svc.counts({ days: 7 });
    expect(t.flags.countOpen).toHaveBeenCalledTimes(1);
    t.tick(61_000);
    await t.svc.counts({ days: 7 });
    expect(t.flags.countOpen).toHaveBeenCalledTimes(2);
    await t.svc.release(String(t.flag._id), STAFF, 'r');
    await t.svc.counts({ days: 7 });
    expect(t.flags.countOpen).toHaveBeenCalledTimes(3);
  });
});
