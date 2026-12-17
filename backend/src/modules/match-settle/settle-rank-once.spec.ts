import { Types } from 'mongoose';
import { MatchSettleService } from './match-settle.service';
import { RankProgressionService } from '@/modules/player-rank-state/rank-progression.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { RankExitKind } from '@/modules/rank-config/types/rank-xp.types';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankStateChangedError } from '@/modules/player-rank-state/repositories/player-rank-state.repository';
import { RankSubTier } from '@/modules/player-rank-state/schemas/player-rank-state.schema';

/**
 * M28 R2 (Nischay's review of fbbec8d7, 2026-12-12): the RANK step was marked
 * done before `applyRank` ran, so a throw inside it lost the match's RXP for
 * good. Now settle saves the ladder before the rank write (`rankBefore`),
 * the write carries the match id (once per match), and the step is marked
 * after. A retry after the write starts from the saved ladder and writes
 * nothing; a retry after an earlier failure starts from the ladder now.
 */
describe('settle: RXP once per match, never lost', () => {
  const now = new Date('2026-12-12T09:00:00.000Z');
  const matchId = new Types.ObjectId();
  const userId = new Types.ObjectId();

  const ladder = (rank: PlayerRankNo, rankXp: number) => ({
    rank,
    subTier: rank === PlayerRankNo.SALIK ? RankSubTier.NONE : RankSubTier.I,
    rankXp,
    demotionShieldActive: false,
    duelWinStreak: 0,
    peakRankThisSeason: rank,
    lastRankedMatchAt: null,
  });

  function setup(opts: {
    state: Record<string, unknown>;
    rankBefore?: Record<string, unknown> | null;
    applied: boolean;
  }) {
    const svc = Object.create(MatchSettleService.prototype) as Record<
      string,
      any
    >;
    const order: string[] = [];
    const calls = {
      setSettlementFields: jest.fn(
        async () => void order.push('save rankBefore'),
      ),
      applyToUser: jest.fn(async (_u: string, delta: number, o: any) => {
        order.push('applyToUser');
        const previous = o.before;
        return {
          previous,
          state: { ...previous, rankXp: previous.rankXp + delta },
          events: [],
          applied: opts.applied,
        };
      }),
      calculate: jest.fn(() => ({
        overridden: true,
        exitKind: RankExitKind.QUIT,
        total_rank_xp: 20,
      })),
      applyRankXpDelta: jest.fn().mockResolvedValue(undefined),
      warn: jest.fn(),
    };
    Object.assign(svc, {
      clock: { now: () => now },
      logger: { error: jest.fn(), warn: calls.warn, log: jest.fn() },
      repo: { setSettlementFields: calls.setSettlementFields },
      rankStates: {
        ensureForSeasonAt: jest.fn().mockResolvedValue(opts.state),
      },
      rankConfig: {
        getActive: jest.fn().mockResolvedValue({}),
        getXpPerSubTier: jest.fn().mockResolvedValue(100),
      },
      rankXp: { calculate: calls.calculate },
      rankProgression: {
        toSnapshot: (s: never) =>
          RankProgressionService.prototype.toSnapshot(s),
        applyToUser: calls.applyToUser,
      },
      leaderboards: { applyRankXpDelta: calls.applyRankXpDelta },
    });
    const match = {
      _id: matchId,
      mode: GameModeCode.DRIFT_DUEL,
      startedAt: now,
      createdAt: now,
      bots: [],
      roster: [
        { slot: 0, rank: { rank: 'salik' } },
        { slot: 1, rank: { rank: 'salik' } },
      ],
    };
    const p = { userId, ticketId: 't1', slot: 0 };
    const me = { ...p, settlement: { rankBefore: opts.rankBefore ?? null } };
    const plan = {
      outcome: 'win',
      rewardExit: 'quit',
      position: 1,
      stats: {
        peak_drift_speed_dkmh: 900,
        drift_points: 500,
        best_single_drift: 90,
      },
    };
    const ctx = {
      match,
      gameModeId: 'gm',
      plan: { points: new Map([[1, 100]]), placements: [] },
    };
    const run = () => svc.applyRank(ctx, p, me, plan, 0, 1);
    return { run, calls, order };
  }

  it('first attempt: the ladder is saved before the rank write; the write is once per match', async () => {
    const state = { seasonId: 4, ...ladder(PlayerRankNo.SALIK, 100) };
    const { run, calls, order } = setup({ state, applied: true });

    const rxp = await run();

    expect(order).toEqual(['save rankBefore', 'applyToUser']);
    expect(calls.setSettlementFields).toHaveBeenCalledWith(matchId, 't1', {
      rankBefore: { ...ladder(PlayerRankNo.SALIK, 100), seasonId: 4 },
    });
    expect(calls.applyToUser).toHaveBeenCalledWith(
      String(userId),
      20,
      expect.objectContaining({
        matchId: String(matchId),
        oncePerMatch: true,
        before: ladder(PlayerRankNo.SALIK, 100),
      }),
    );
    // the attempt that wrote the RXP moves the board
    expect(calls.applyRankXpDelta).toHaveBeenCalledWith(
      String(userId),
      'gm',
      20,
    );
    expect(rxp.before.rank_xp).toBe(100);
    expect(rxp.after.rank_xp).toBe(120);
  });

  it('retry after the write (the row holds the match): starts from the saved ladder, writes and moves nothing again', async () => {
    // Since then the row moved on (another match): Saqr I at 30.
    const state = {
      seasonId: 4,
      ...ladder(PlayerRankNo.SAQR, 30),
      rankedMatchIds: ['x', String(matchId)],
    };
    const saved = { ...ladder(PlayerRankNo.SALIK, 100), seasonId: 4 };
    const { run, calls } = setup({ state, rankBefore: saved, applied: false });

    const rxp = await run();

    expect(calls.setSettlementFields).not.toHaveBeenCalled();
    expect(calls.calculate.mock.calls[0][0]).toEqual(
      expect.objectContaining({ playerRank: PlayerRankNo.SALIK }),
    );
    expect(calls.applyToUser.mock.calls[0][2].before).toEqual(
      ladder(PlayerRankNo.SALIK, 100),
    );
    expect(calls.applyRankXpDelta).not.toHaveBeenCalled();
    // the same result the first attempt showed
    expect(rxp.before.rank_xp).toBe(100);
    expect(rxp.after.rank_xp).toBe(120);
  });

  it('retry after a failure before the write: starts from the ladder now (a stale saved one is replaced)', async () => {
    const state = { seasonId: 4, ...ladder(PlayerRankNo.SALIK, 140) };
    const stale = { ...ladder(PlayerRankNo.SALIK, 100), seasonId: 4 };
    const { run, calls } = setup({ state, rankBefore: stale, applied: true });

    await run();

    expect(calls.setSettlementFields).toHaveBeenCalledWith(matchId, 't1', {
      rankBefore: { ...ladder(PlayerRankNo.SALIK, 140), seasonId: 4 },
    });
    expect(calls.applyToUser.mock.calls[0][2].before.rankXp).toBe(140);
    expect(calls.applyRankXpDelta).toHaveBeenCalled();
  });

  it('applied but no saved ladder (cannot happen after this fix): warned, nothing written', async () => {
    const state = {
      seasonId: 4,
      ...ladder(PlayerRankNo.SALIK, 120),
      rankedMatchIds: [String(matchId)],
    };
    const { run, calls } = setup({ state, rankBefore: null, applied: false });

    await run();

    expect(calls.warn).toHaveBeenCalledWith(
      expect.stringContaining('already applied'),
    );
    expect(calls.setSettlementFields).not.toHaveBeenCalled();
    expect(calls.applyRankXpDelta).not.toHaveBeenCalled();
  });

  it('BF69: a voided match taken off the ladder meanwhile → worked out again from the new place', async () => {
    const state = { seasonId: 4, ...ladder(PlayerRankNo.SALIK, 100) };
    const { run, calls } = setup({ state, applied: true });
    calls.applyToUser.mockImplementationOnce(async () => {
      state.rankXp = 60;
      throw new RankStateChangedError(String(userId), 4);
    });
    const rxp = await run();
    expect(calls.applyToUser).toHaveBeenCalledTimes(2);
    expect(rxp.before.rank_xp).toBe(60);
    expect(rxp.after.rank_xp).toBe(80);
    expect(calls.setSettlementFields).toHaveBeenLastCalledWith(matchId, 't1', {
      rankBefore: { ...ladder(PlayerRankNo.SALIK, 60), seasonId: 4 },
    });
    expect(calls.applyRankXpDelta).toHaveBeenCalledTimes(1);
  });

  it('BF69: any other error is not retried here (the settle retry handles it)', async () => {
    const state = { seasonId: 4, ...ladder(PlayerRankNo.SALIK, 100) };
    const { run, calls } = setup({ state, applied: true });
    calls.applyToUser.mockRejectedValueOnce(new Error('mongo down'));
    await expect(run()).rejects.toThrow('mongo down');
    expect(calls.applyToUser).toHaveBeenCalledTimes(1);
  });
});
