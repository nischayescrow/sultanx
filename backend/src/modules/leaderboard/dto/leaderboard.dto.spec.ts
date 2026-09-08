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

  it('UpdateLeaderboardDto accepts negative RankXP', async () => {
    const errors = await validateDto(UpdateLeaderboardDto, {
      dailyRankXp: -20,
    });
    expect(errors).toHaveLength(0);
  });

  describe('GetLeaderboardTableQueryDto — all valid inputs', () => {
    it.each([
      [LeaderboardPeriod.TODAY, true],
      [LeaderboardPeriod.WEEKLY, true],
      [LeaderboardPeriod.SEASON, true],
      [LeaderboardPeriod.TODAY, false],
      [LeaderboardPeriod.WEEKLY, false],
      [LeaderboardPeriod.SEASON, false],
    ])('period=%s global=%s', async (period, global) => {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        period,
        gameMode: MONGO,
        global,
      });
      expect(errors).toHaveLength(0);
    });

    it('accepts string period/global and defaults period to TODAY', async () => {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        period: '1',
        gameMode: MONGO,
        global: 'false',
      });
      expect(errors).toHaveLength(0);
    });

    it('defaults period when omitted', async () => {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        gameMode: MONGO,
      });
      expect(errors).toHaveLength(0);
    });
  });

  describe('GetLeaderboardTableQueryDto — invalid inputs', () => {
    it('requires gameMode', async () => {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        period: LeaderboardPeriod.TODAY,
        global: 'false',
      });
      expect(hasErrorOn(errors, 'gameMode')).toBe(true);
    });

    it('rejects string period aliases', async () => {
      for (const period of ['ALL_TIME', 'today', 'weekly', 'season']) {
        const errors = await validateDto(GetLeaderboardTableQueryDto, {
          period,
          gameMode: MONGO,
        });
        expect(hasErrorOn(errors, 'period')).toBe(true);
      }
    });

    it('rejects out-of-range period', async () => {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        period: 99,
        gameMode: MONGO,
      });
      expect(hasErrorOn(errors, 'period')).toBe(true);
    });

    it('rejects non-mongo gameMode identity', async () => {
      const errors = await validateDto(GetLeaderboardTableQueryDto, {
        period: LeaderboardPeriod.TODAY,
        gameMode: 'DriftDual',
      });
      expect(hasErrorOn(errors, 'gameMode')).toBe(true);
    });
  });
});
