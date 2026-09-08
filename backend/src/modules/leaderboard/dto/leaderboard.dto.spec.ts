import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from './create-leaderboard.dto';
import { GetLeaderboardTableQueryDto } from './get-leaderboard-table.query.dto';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('Leaderboard DTOs (unit)', () => {
  it('CreateLeaderboardDto accepts valid payload', async () => {
    const errors = await validateDto(CreateLeaderboardDto, {
      userId: MONGO,
      gameMode: MONGO,
      dailyRankXp: 10,
      weeklyRankXp: 50,
      seasonRankXp: 200,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateLeaderboardDto rejects missing gameMode', async () => {
    const errors = await validateDto(CreateLeaderboardDto, {
      userId: MONGO,
    });
    expect(hasErrorOn(errors, 'gameMode')).toBe(true);
  });

  it('UpdateLeaderboardDto accepts partial', async () => {
    const errors = await validateDto(UpdateLeaderboardDto, {
      dailyRankXp: -20,
    });
    expect(errors).toHaveLength(0);
  });

  it('GetLeaderboardTableQueryDto accepts numeric period and mongo gameMode', async () => {
    const errors = await validateDto(GetLeaderboardTableQueryDto, {
      period: '2',
      gameMode: MONGO,
      global: 'true',
    });
    expect(errors).toHaveLength(0);
  });

  it('GetLeaderboardTableQueryDto requires gameMode', async () => {
    const errors = await validateDto(GetLeaderboardTableQueryDto, {
      period: LeaderboardPeriod.TODAY,
      global: 'false',
    });
    expect(hasErrorOn(errors, 'gameMode')).toBe(true);
  });

  it('GetLeaderboardTableQueryDto rejects string period aliases', async () => {
    for (const period of ['ALL_TIME', 'today', 'weekly', 'season']) {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        period,
        gameMode: MONGO,
      });
      expect(hasErrorOn(errors, 'period')).toBe(true);
    }
  });

  it('GetLeaderboardTableQueryDto rejects non-mongo gameMode identity', async () => {
    const errors = await validateDto(GetLeaderboardTableQueryDto, {
      period: LeaderboardPeriod.TODAY,
      gameMode: 'DriftDual',
    });
    expect(hasErrorOn(errors, 'gameMode')).toBe(true);
  });
});
