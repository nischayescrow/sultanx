import { Types } from 'mongoose';
import { MatchSettleService } from './match-settle.service';

/**
 * M28 R2 (staging, 2026-12-11): a first Training's result stayed `pending`
 * past the client's ~65 s of polls. A settle attempt that throws used to keep
 * the match in `scoring` and the participant `settling`; the BullMQ retries
 * (2-16 s) could not claim either again before SETTLE_STALE_MS (2 min), so
 * only the sweep settled it, 2-3 min later. A failed attempt now hands back
 * its own claims and rethrows, so the job's next retry settles the match.
 */
describe('settle claims: a failed attempt hands them back', () => {
  const scoringAt = new Date('2026-12-11T08:07:05.000Z');
  const claimAt = new Date('2026-12-11T08:07:05.250Z');

  type Svc = Record<string, unknown> & {
    settleMatch(id: string): Promise<void>;
  };

  function setup(repo: Record<string, jest.Mock>) {
    const svc = Object.create(MatchSettleService.prototype) as Svc;
    const logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    svc.repo = repo;
    svc.logger = logger;
    svc.clock = { now: () => claimAt };
    return { svc, logger };
  }

  function match() {
    return {
      _id: new Types.ObjectId(),
      status: 'scoring',
      scoringAt,
      participants: [
        { ticketId: 't1', userId: new Types.ObjectId(), settlement: null },
      ],
    };
  }

  it('settleMatch: the match goes back to `ended` and the error is rethrown', async () => {
    const m = match();
    const repo = { releaseScoringClaim: jest.fn().mockResolvedValue(true) };
    const { svc } = setup(repo);
    svc.claimMatch = jest.fn().mockResolvedValue(m);
    svc.context = jest.fn().mockRejectedValue(new Error('boom'));

    await expect(svc.settleMatch(String(m._id))).rejects.toThrow('boom');
    // M28 R2: with the time the sweep may retry it (settle-retry-cap.spec.ts)
    expect(repo.releaseScoringClaim).toHaveBeenCalledWith(
      m._id,
      scoringAt,
      new Date(claimAt.getTime() + 60_000),
    );
  });

  it('settleMatch: a successful attempt hands nothing back', async () => {
    const m = match();
    const repo = { releaseScoringClaim: jest.fn() };
    const { svc } = setup(repo);
    svc.claimMatch = jest.fn().mockResolvedValue(m);
    svc.context = jest
      .fn()
      .mockResolvedValue({ plan: { participants: [{ ticketId: 't1' }] } });
    svc.settleParticipant = jest.fn().mockResolvedValue(undefined);
    svc.finishMatch = jest.fn().mockResolvedValue(undefined);

    await svc.settleMatch(String(m._id));
    expect(svc.settleParticipant).toHaveBeenCalledTimes(1);
    expect(repo.releaseScoringClaim).not.toHaveBeenCalled();
  });

  it('settleMatch: nothing claimed (another worker has it), nothing handed back', async () => {
    const repo = { releaseScoringClaim: jest.fn() };
    const { svc } = setup(repo);
    svc.claimMatch = jest.fn().mockResolvedValue(null);
    svc.context = jest.fn();

    await svc.settleMatch('x');
    expect(svc.context).not.toHaveBeenCalled();
    expect(repo.releaseScoringClaim).not.toHaveBeenCalled();
  });

  it('settleMatch: a release that fails is logged; the first error still wins', async () => {
    const m = match();
    const repo = {
      releaseScoringClaim: jest.fn().mockRejectedValue(new Error('db down')),
    };
    const { svc, logger } = setup(repo);
    svc.claimMatch = jest.fn().mockResolvedValue(m);
    svc.context = jest.fn().mockRejectedValue(new Error('boom'));

    await expect(svc.settleMatch(String(m._id))).rejects.toThrow('boom');
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('release: Error: db down'),
    );
  });

  it('settleParticipant: its own claim (taken at `now`) is handed back, then the error', async () => {
    const m = match();
    const repo = {
      claimSettlement: jest.fn().mockResolvedValue(true),
      releaseSettlementClaim: jest.fn().mockResolvedValue(true),
    };
    const { svc } = setup(repo);
    svc.settleClaimed = jest.fn().mockRejectedValue(new Error('step failed'));
    const settleParticipant = (
      svc as unknown as {
        settleParticipant(c: unknown, p: unknown, plan: unknown): Promise<void>;
      }
    ).settleParticipant.bind(svc);

    await expect(
      settleParticipant({ match: m }, m.participants[0], { ticketId: 't1' }),
    ).rejects.toThrow('step failed');
    expect(repo.releaseSettlementClaim).toHaveBeenCalledWith(
      m._id,
      't1',
      claimAt,
    );
  });

  it('settleParticipant: not claimed (settled or held by another attempt), nothing runs or is handed back', async () => {
    const m = match();
    const repo = {
      claimSettlement: jest.fn().mockResolvedValue(false),
      releaseSettlementClaim: jest.fn(),
    };
    const { svc } = setup(repo);
    svc.settleClaimed = jest.fn();
    const settleParticipant = (
      svc as unknown as {
        settleParticipant(c: unknown, p: unknown, plan: unknown): Promise<void>;
      }
    ).settleParticipant.bind(svc);

    await settleParticipant({ match: m }, m.participants[0], {
      ticketId: 't1',
    });
    expect(svc.settleClaimed).not.toHaveBeenCalled();
    expect(repo.releaseSettlementClaim).not.toHaveBeenCalled();
  });
});
