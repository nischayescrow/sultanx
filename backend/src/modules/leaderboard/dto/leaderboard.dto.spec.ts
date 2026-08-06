import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from './create-leaderboard.dto';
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
});
