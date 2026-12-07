import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import { ScoreConfigStatus } from '../schemas/score-config.schema';
import {
  CreateScoreConfigDto,
  UpdateScoreConfigDto,
} from './score-config.dto';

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

const validGameModeId = new Types.ObjectId().toHexString();

const validCreatePayload = {
  gameMode: validGameModeId,
  version: 1,
  status: ScoreConfigStatus.ACTIVE,
  driftPointsPerExp: 500,
  driftPointExpPerUnit: 1,
  longestDriftBaseSeconds: 1,
  longestDriftExpPerSecond: 0.5,
  speedBaseSpeed: 60,
  speedBaseXp: 2,
  speedExponent: 3,
  speedCapSpeed: 200,
  speedCapXp: 74,
  matchWinExp: 30,
  matchLossExp: 10,
  matchDrawExp: 15,
  winStreakTiers: [
    { minWins: 2, exp: 5 },
    { minWins: 3, exp: 10 },
  ],
  firstMatchOfDayExp: 15,
  playTimeBaseSeconds: 1,
  playTimeExpPerSecond: 0.06,
  softCurrencyRatio: 0.1,
  enablePlayTime: false,
  enableMatchResult: true,
  enableWinStreak: true,
  enableFirstMatchOfDay: true,
  enableChallengeExp: false,
  inputCaps: {
    maxDriftScore: 500000,
    maxDriftScoreByRoom: {
      online: 500000,
      customPublic: 500000,
      customPrivate: 500000,
      training: 500000,
    },
    maxPeakSpeed: 400,
    maxLongestDriftSec: 600,
    maxPlayTimeSec: 900,
  },
};

describe('CreateScoreConfigDto', () => {
  it('accepts a valid full payload', async () => {
    const result = await transformDto(CreateScoreConfigDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        gameMode: validGameModeId,
        version: 1,
        status: ScoreConfigStatus.ACTIVE,
        driftPointsPerExp: 500,
        softCurrencyRatio: 0.1,
        enablePlayTime: false,
        winStreakTiers: [
          { minWins: 2, exp: 5 },
          { minWins: 3, exp: 10 },
        ],
        inputCaps: {
          maxDriftScore: 500000,
          maxDriftScoreByRoom: {
            online: 500000,
            customPublic: 500000,
            customPrivate: 500000,
            training: 500000,
          },
          maxPeakSpeed: 400,
          maxLongestDriftSec: 600,
          maxPlayTimeSec: 900,
        },
      }),
    );
  });

  it('accepts a valid payload with only required gameMode', async () => {
    const result = await transformDto(CreateScoreConfigDto, {
      gameMode: validGameModeId,
    });

    expect(result).toEqual(
      expect.objectContaining({
        gameMode: validGameModeId,
      }),
    );
    expect(result.status).toBeUndefined();
    expect(result.driftPointsPerExp).toBeUndefined();
  });

  describe('required fields', () => {
    it('rejects when gameMode is missing', async () => {
      const { gameMode: _gameMode, ...rest } = validCreatePayload;

      await expect(
        transformDto(CreateScoreConfigDto, rest),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'maxDriftScore',
      'maxPeakSpeed',
      'maxLongestDriftSec',
      'maxPlayTimeSec',
    ] as const)(
      'rejects when inputCaps.%s is missing',
      async (field) => {
        const inputCaps = { ...validCreatePayload.inputCaps };
        delete inputCaps[field];

        await expect(
          transformDto(CreateScoreConfigDto, {
            ...validCreatePayload,
            inputCaps,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when winStreakTiers is an empty array', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          winStreakTiers: [],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when winStreakTiers item is missing minWins', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          winStreakTiers: [{ exp: 5 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects invalid gameMode mongo id', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          gameMode: 'not-an-object-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-numeric driftPointsPerExp', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          driftPointsPerExp: 'five-hundred',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects driftPointsPerExp below 1', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          driftPointsPerExp: 0,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-boolean enablePlayTime', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          enablePlayTime: 'yes',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-object inputCaps', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          inputCaps: 'caps',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-array winStreakTiers', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          winStreakTiers: { minWins: 2, exp: 5 },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects winStreakTiers.minWins below 1', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          winStreakTiers: [{ minWins: 0, exp: 5 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid ScoreConfigStatus values', async () => {
      const inactive = await transformDto(CreateScoreConfigDto, {
        ...validCreatePayload,
        status: ScoreConfigStatus.INACTIVE,
      });
      const active = await transformDto(CreateScoreConfigDto, {
        ...validCreatePayload,
        status: ScoreConfigStatus.ACTIVE,
      });

      expect(inactive.status).toBe(ScoreConfigStatus.INACTIVE);
      expect(active.status).toBe(ScoreConfigStatus.ACTIVE);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          status: 'draft',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects unknown nested inputCaps properties', async () => {
      await expect(
        transformDto(CreateScoreConfigDto, {
          ...validCreatePayload,
          inputCaps: {
            ...validCreatePayload.inputCaps,
            extraCap: 1,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateScoreConfigDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateScoreConfigDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateScoreConfigDto, {
      matchWinExp: 40,
    });

    expect(result).toEqual({ matchWinExp: 40 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateScoreConfigDto, {
      status: ScoreConfigStatus.INACTIVE,
      enablePlayTime: true,
      softCurrencyRatio: 0.2,
    });

    expect(result).toEqual({
      status: ScoreConfigStatus.INACTIVE,
      enablePlayTime: true,
      softCurrencyRatio: 0.2,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateScoreConfigDto, { gameMode: 'bad-id' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateScoreConfigDto, { speedCapXp: 'seventy-four' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateScoreConfigDto, { status: 'published' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateScoreConfigDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
