import { Logger } from '@nestjs/common';
import { SeasonEndTaskService } from './season-end-task.service';
import type { CrewSeasonScoreService } from '@/modules/crew-season-score/crew-season-score.service';
import type { SeasonRankResetService } from '@/modules/player-rank-state/season-rank-reset.service';
import type { SeasonTrailService } from '@/modules/player-rank-state/season-trail.service';
import type { RedisService } from '@/modules/redis/redis.service';

describe('SeasonEndTaskService (BF21: one ordered season-end chain)', () => {
  const order: string[] = [];
  const rankReset = {
    runEndedSeasons: jest.fn(async () => {
      order.push('rank');
      return [];
    }),
  };
  const seasonTrails = {
    runEndedSeasons: jest.fn(async () => {
      order.push('trails');
      return [];
    }),
  };
  const crewScores = {
    runEndedSeasons: jest.fn(async () => {
      order.push('crew');
      return [];
    }),
  };
  const redis = {
    tryLock: jest.fn().mockResolvedValue(true),
    unlock: jest.fn().mockResolvedValue(undefined),
  };
  const task = new SeasonEndTaskService(
    rankReset as unknown as SeasonRankResetService,
    seasonTrails as unknown as SeasonTrailService,
    crewScores as unknown as CrewSeasonScoreService,
    redis as unknown as RedisService,
  );

  beforeEach(() => {
    order.length = 0;
    jest.clearAllMocks();
    redis.tryLock.mockResolvedValue(true);
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  it('runs rank reset → season trails → crew season end', async () => {
    await task.runChain('cron');
    expect(order).toEqual(['rank', 'trails', 'crew']);
    expect(redis.unlock).toHaveBeenCalledWith(
      'season_end_chain',
      expect.any(String),
    );
  });

  it('a failed step stops the later ones (they need the reset rows)', async () => {
    rankReset.runEndedSeasons.mockRejectedValueOnce(new Error('db down'));
    await expect(task.runChain('cron')).resolves.toBeUndefined();
    expect(seasonTrails.runEndedSeasons).not.toHaveBeenCalled();
    expect(crewScores.runEndedSeasons).not.toHaveBeenCalled();
    expect(redis.unlock).toHaveBeenCalled();
  });

  it('skips while another instance runs the chain', async () => {
    redis.tryLock.mockResolvedValueOnce(false);
    await task.runChain('startup');
    expect(order).toEqual([]);
  });
});
