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
      period: LeaderboardPeriod.ALL_TIME,
      totalDriftScore: 100,
      totalXp: 50,
      matchesPlayed: 1,
      wins: 0,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateLeaderboardDto rejects invalid period', async () => {
    const errors = await validateDto(CreateLeaderboardDto, {
      userId: MONGO,
      period: 99,
    });
    expect(hasErrorOn(errors, 'period')).toBe(true);
  });

  it('UpdateLeaderboardDto accepts partial', async () => {
    const errors = await validateDto(UpdateLeaderboardDto, { wins: 3 });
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

  it('GetLeaderboardTableQueryDto parses global false', async () => {
    const errors = await validateDto(GetLeaderboardTableQueryDto, {
      period: 0,
      global: 'false',
    });
    expect(errors).toHaveLength(0);
  });

  it('GetLeaderboardTableQueryDto rejects string period aliases', async () => {
    for (const period of ['ALL_TIME', 'today', 'weekly', 'season']) {
      const errors = await validateDto(GetLeaderboardTableQueryDto, { period });
      expect(hasErrorOn(errors, 'period')).toBe(true);
    }
  });

  it('GetLeaderboardTableQueryDto rejects non-mongo gameMode identity', async () => {
    const errors = await validateDto(GetLeaderboardTableQueryDto, {
      period: 0,
      gameMode: 'DriftDual',
    });
    expect(hasErrorOn(errors, 'gameMode')).toBe(true);
  });
});
