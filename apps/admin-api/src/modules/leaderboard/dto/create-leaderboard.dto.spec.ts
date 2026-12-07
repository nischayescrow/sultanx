import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  CreateLeaderboardDto,
  UpdateLeaderboardDto,
} from './create-leaderboard.dto';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';

/** Matches global ValidationPipe options in main.ts */
const validationPipe = new ValidationPipe({
  stopAtFirstError: true,
  forbidNonWhitelisted: true,
  transform: true,
  whitelist: true,
});

async function transformDto<T>(
  metatype: new (...args: unknown[]) => T,
  payload: unknown,
): Promise<T> {
  return validationPipe.transform(payload, {
    type: 'body',
    metatype,
  }) as Promise<T>;
}

const validCreatePayload = {
  userId: new Types.ObjectId().toHexString(),
  period: LeaderboardPeriod.ALL_TIME,
  totalDriftScore: 100,
  totalXp: 50,
  matchesPlayed: 10,
  wins: 3,
};

describe('CreateLeaderboardDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateLeaderboardDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        userId: validCreatePayload.userId,
        period: LeaderboardPeriod.ALL_TIME,
        totalDriftScore: 100,
        totalXp: 50,
        matchesPlayed: 10,
        wins: 3,
      }),
    );
  });

  it('accepts a valid payload with optional gameMode and without optional scores', async () => {
    const gameMode = new Types.ObjectId().toHexString();
    const result = await transformDto(CreateLeaderboardDto, {
      userId: validCreatePayload.userId,
      gameMode,
      period: LeaderboardPeriod.WEEKLY,
    });

    expect(result).toEqual(
      expect.objectContaining({
        userId: validCreatePayload.userId,
        gameMode,
        period: LeaderboardPeriod.WEEKLY,
      }),
    );
    expect(result.totalDriftScore).toBeUndefined();
    expect(result.totalXp).toBeUndefined();
  });

  describe('required fields', () => {
    it.each(['userId', 'period'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateLeaderboardDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when userId is empty string', async () => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          userId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string userId', async () => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          userId: 12345,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string gameMode', async () => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          gameMode: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'totalDriftScore',
      'totalXp',
      'matchesPlayed',
      'wins',
    ] as const)('rejects non-numeric %s', async (field) => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          [field]: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'totalDriftScore',
      'totalXp',
      'matchesPlayed',
      'wins',
    ] as const)('rejects negative %s', async (field) => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          [field]: -1,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts all valid LeaderboardPeriod values', async () => {
      for (const period of [
        LeaderboardPeriod.ALL_TIME,
        LeaderboardPeriod.DAILY,
        LeaderboardPeriod.WEEKLY,
        LeaderboardPeriod.MONTHLY,
      ]) {
        const result = await transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          period,
        });
        expect(result.period).toBe(period);
      }
    });

    it('rejects invalid period enum value', async () => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          period: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum period string', async () => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          period: 'NOT_A_PERIOD',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateLeaderboardDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateLeaderboardDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateLeaderboardDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateLeaderboardDto, {
      totalDriftScore: 250,
    });

    expect(result).toEqual({ totalDriftScore: 250 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateLeaderboardDto, {
      totalXp: 80,
      wins: 5,
      period: LeaderboardPeriod.DAILY,
    });

    expect(result).toEqual({
      totalXp: 80,
      wins: 5,
      period: LeaderboardPeriod.DAILY,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateLeaderboardDto, { userId: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateLeaderboardDto, { matchesPlayed: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateLeaderboardDto, { period: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateLeaderboardDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
