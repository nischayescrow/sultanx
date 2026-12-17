import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  PlayerRankStateRepository,
  RANKED_MATCH_IDS_KEPT,
  RankStateChangedError,
} from './repositories/player-rank-state.repository';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';

/** M28 R2: the rank-state write that applies a match's RXP at most once. */
describe('rank state: one write per match', () => {
  const userId = new Types.ObjectId().toHexString();

  function repoWith(updated: unknown, existing: unknown) {
    const model = {
      findOneAndUpdate: jest.fn(() => ({
        lean: () => Promise.resolve(updated),
      })),
      findOne: jest.fn(() => ({ lean: () => Promise.resolve(existing) })),
    };
    const repo = new PlayerRankStateRepository(model as never);
    return { repo, model };
  }

  it('repository: skips a row already holding the match; writes the patch and the id (last 50) in one update', async () => {
    const doc = { rankXp: 40, rankedMatchIds: ['m1'] };
    const { repo, model } = repoWith(doc, null);

    const res = await repo.updateByUserAndSeasonOnce(
      userId,
      3,
      { rankXp: 40 },
      'm1',
    );

    expect(res).toEqual({ doc, applied: true });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      {
        userId: new Types.ObjectId(userId),
        seasonId: 3,
        rankedMatchIds: { $ne: 'm1' },
      },
      {
        $set: { rankXp: 40 },
        $push: {
          rankedMatchIds: { $each: ['m1'], $slice: -RANKED_MATCH_IDS_KEPT },
        },
      },
      { returnDocument: 'after' },
    );
    expect(model.findOne).not.toHaveBeenCalled();
    expect(RANKED_MATCH_IDS_KEPT).toBe(50);
  });

  it('repository: already written → the row unchanged, applied false', async () => {
    const row = { rankXp: 40, rankedMatchIds: ['m1'] };
    const { repo } = repoWith(null, row);
    await expect(
      repo.updateByUserAndSeasonOnce(userId, 3, { rankXp: 80 }, 'm1'),
    ).resolves.toEqual({ doc: row, applied: false });
  });

  it('BF69 repository: written only while the row is at the place the RXP was worked out from', async () => {
    const from = {
      rank: PlayerRankNo.SAQR,
      subTier: RankSubTier.II,
      rankXp: 40,
    };
    const { repo, model } = repoWith(null, {
      rankXp: 10,
      rankedMatchIds: ['m0'],
    });
    await expect(
      repo.updateByUserAndSeasonOnce(userId, 3, { rankXp: 80 }, 'm1', from),
    ).rejects.toBeInstanceOf(RankStateChangedError);
    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining(from),
      expect.anything(),
      expect.anything(),
    );
    // already written by an earlier attempt: not a conflict
    const again = repoWith(null, { rankXp: 10, rankedMatchIds: ['m1'] });
    await expect(
      again.repo.updateByUserAndSeasonOnce(userId, 3, {}, 'm1', from),
    ).resolves.toMatchObject({ applied: false });
  });

  it('repository: no row at all is still an error', async () => {
    const { repo } = repoWith(null, null);
    await expect(
      repo.updateByUserAndSeasonOnce(userId, 3, { rankXp: 80 }, 'm1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  function service(applied: boolean) {
    const svc = Object.create(PlayerRankStateService.prototype) as Record<
      string,
      unknown
    > &
      PlayerRankStateService;
    const doc = { rankXp: 40 };
    const stateRepo = {
      updateByUserAndSeasonOnce: jest.fn().mockResolvedValue({ doc, applied }),
    };
    const afterWrite = jest.fn().mockResolvedValue(undefined);
    const logger = { error: jest.fn() };
    Object.assign(svc, { stateRepo, afterWrite, logger });
    return { svc, stateRepo, afterWrite, logger, doc };
  }

  const place = {
    rank: PlayerRankNo.SALIK,
    subTier: RankSubTier.NONE,
    rankXp: 160,
  };
  const current = { ...place, peakRankThisSeason: PlayerRankNo.SALIK };

  it('service: a promotion raises the season peak; cache and User.rank refresh after the write', async () => {
    const { svc, stateRepo, afterWrite, doc } = service(true);
    const res = await svc.updateStateOnce(
      userId,
      { rank: PlayerRankNo.SAQR },
      3,
      current,
      'm1',
    );
    expect(res).toEqual({ doc, applied: true });
    const patch = {
      rank: PlayerRankNo.SAQR,
      peakRankThisSeason: PlayerRankNo.SAQR,
    };
    expect(stateRepo.updateByUserAndSeasonOnce).toHaveBeenCalledWith(
      userId,
      3,
      patch,
      'm1',
      place,
    );
    expect(afterWrite).toHaveBeenCalledWith(userId, 3, doc, patch);
  });

  it('service: nothing written (already applied) → no refresh', async () => {
    const { svc, afterWrite } = service(false);
    const res = await svc.updateStateOnce(
      userId,
      { rankXp: 1 },
      3,
      current,
      'm1',
    );
    expect(res.applied).toBe(false);
    expect(afterWrite).not.toHaveBeenCalled();
  });

  it('service: a refresh failure after the write is logged, not thrown', async () => {
    const { svc, afterWrite, logger } = service(true);
    afterWrite.mockRejectedValueOnce(new Error('redis down'));
    const res = await svc.updateStateOnce(
      userId,
      { rankXp: 1 },
      3,
      current,
      'm1',
    );
    expect(res.applied).toBe(true);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining(
        'match m1: refresh after write: Error: redis down',
      ),
    );
  });
});
