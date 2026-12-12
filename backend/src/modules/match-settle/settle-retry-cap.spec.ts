import { Types } from 'mongoose';
import {
  MatchSettleService,
  MAX_SETTLE_ATTEMPTS,
  SETTLE_RETRY_MAX_MS,
  SETTLE_STALE_MS,
  settleRetryDelayMs,
} from './match-settle.service';

/**
 * M28 R2 (Nischay's review of fbbec8d7, 2026-12-12): a match whose settle
 * throws every time went back to `ended` and the sweep (the 50 oldest each
 * minute) took it again on every pass, forever; 50 such matches would keep
 * every newer one waiting. Each claim now counts; after a failure the sweep
 * waits (1 min, doubling, at most 1 h) and stops at MAX_SETTLE_ATTEMPTS,
 * logging the match. The job's own retries (2-16 s) do not wait.
 */
describe('settle retries: backoff and an attempt cap', () => {
  const MIN = 60_000;
  const scoringAt = new Date('2026-12-12T09:00:00.000Z');
  const now = new Date('2026-12-12T09:00:00.500Z');

  type Svc = Record<string, unknown> & {
    settleMatch(id: string): Promise<void>;
    sweep(): Promise<number>;
  };

  function setup(repo: Record<string, jest.Mock>) {
    const svc = Object.create(MatchSettleService.prototype) as Svc;
    const logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    svc.repo = repo;
    svc.logger = logger;
    svc.clock = { now: () => now };
    return { svc, logger };
  }

  function failing(svc: Svc, settleAttempts: number) {
    const m = {
      _id: new Types.ObjectId(),
      status: 'scoring',
      scoringAt,
      settleAttempts,
      participants: [],
    };
    svc.claimMatch = jest.fn().mockResolvedValue(m);
    svc.context = jest.fn().mockRejectedValue(new Error('boom'));
    return m;
  }

  it('the wait after the n-th failure: 1 min doubling, at most 1 h', () => {
    expect([1, 2, 3, 4, 5, 6].map(settleRetryDelayMs)).toEqual([
      1 * MIN,
      2 * MIN,
      4 * MIN,
      8 * MIN,
      16 * MIN,
      32 * MIN,
    ]);
    expect(settleRetryDelayMs(7)).toBe(SETTLE_RETRY_MAX_MS);
    expect(settleRetryDelayMs(MAX_SETTLE_ATTEMPTS)).toBe(60 * MIN);
    expect(settleRetryDelayMs(0)).toBe(1 * MIN);
  });

  it('job retries (5) then the sweep give a failing match about 4 h before it stops', () => {
    let waited = 0;
    for (let n = 5; n < MAX_SETTLE_ATTEMPTS; n++)
      waited += settleRetryDelayMs(n);
    expect(waited).toBe((16 + 32 + 60 + 60 + 60) * MIN);
  });

  it('a failed attempt goes back to `ended` with the time the sweep may retry it', async () => {
    const repo = { releaseScoringClaim: jest.fn().mockResolvedValue(true) };
    const { svc, logger } = setup(repo);
    const m = failing(svc, 3);

    await expect(svc.settleMatch(String(m._id))).rejects.toThrow('boom');
    expect(repo.releaseScoringClaim).toHaveBeenCalledWith(
      m._id,
      scoringAt,
      new Date(now.getTime() + 4 * MIN),
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('at MAX_SETTLE_ATTEMPTS the match is logged with its last error (the sweep skips it from now on)', async () => {
    const repo = { releaseScoringClaim: jest.fn().mockResolvedValue(true) };
    const { svc, logger } = setup(repo);
    const m = failing(svc, MAX_SETTLE_ATTEMPTS);

    await expect(svc.settleMatch(String(m._id))).rejects.toThrow('boom');
    expect(logger.error).toHaveBeenCalledTimes(1);
    const line = String(logger.error.mock.calls[0][0]);
    expect(line).toContain(`match ${String(m._id)}`);
    expect(line).toContain(`settle failed ${MAX_SETTLE_ATTEMPTS} times`);
    expect(line).toContain('set settleAttempts to 0');
    expect(line).toContain('Error: boom');
    expect(repo.releaseScoringClaim).toHaveBeenCalled();
  });

  it('a match from before the counter (no settleAttempts) counts as its first attempt', async () => {
    const repo = { releaseScoringClaim: jest.fn().mockResolvedValue(true) };
    const { svc } = setup(repo);
    const m = failing(svc, 0);
    delete (m as Partial<typeof m>).settleAttempts;

    await expect(svc.settleMatch(String(m._id))).rejects.toThrow('boom');
    expect(repo.releaseScoringClaim).toHaveBeenCalledWith(
      m._id,
      scoringAt,
      new Date(now.getTime() + 1 * MIN),
    );
  });

  it('every claim counts an attempt (stale `scoring` claims too)', async () => {
    const id = new Types.ObjectId();
    const repo = {
      findById: jest.fn().mockResolvedValue({
        _id: id,
        status: 'scoring',
        scoringAt: new Date(now.getTime() - SETTLE_STALE_MS - 1),
        rev: 7,
      }),
      casUpdate: jest.fn().mockResolvedValue({ _id: id }),
    };
    const { svc } = setup(repo);
    const claimMatch = (
      svc as unknown as { claimMatch(id: string): Promise<unknown> }
    ).claimMatch.bind(svc);

    await claimMatch(String(id));
    expect(repo.casUpdate).toHaveBeenCalledWith(id, 7, {
      $set: { status: 'scoring', scoringAt: now },
      $inc: { settleAttempts: 1 },
    });
  });

  it('the sweep asks only for matches past their wait and under the cap', async () => {
    const repo = { findUnsettled: jest.fn().mockResolvedValue([]) };
    const { svc } = setup(repo);
    svc.redis = {
      tryLock: jest.fn().mockResolvedValue(true),
      unlock: jest.fn().mockResolvedValue(undefined),
    };

    await svc.sweep();
    expect(repo.findUnsettled).toHaveBeenCalledWith(
      new Date(now.getTime() - SETTLE_STALE_MS),
      now,
      MAX_SETTLE_ATTEMPTS,
      50,
    );
  });
});
