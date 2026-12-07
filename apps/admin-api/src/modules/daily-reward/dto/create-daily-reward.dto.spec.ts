import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './create-daily-reward.dto';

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

const rewardId = new Types.ObjectId().toHexString();

function buildRewardDay(dayOffset: number) {
  return {
    date: `2026-07-${String(16 + dayOffset).padStart(2, '0')}T00:00:00.000Z`,
    rewardIds: [rewardId],
    rewardTitleText: `Day ${dayOffset + 1} Reward`,
    rewardAmtText: '100 Coins',
  };
}

const validCreatePayload = {
  isActive: false,
  startDate: '2026-07-16T00:00:00.000Z',
  endDate: '2026-07-22T23:59:59.000Z',
  displayName: 'July Daily Cycle',
  rewards: Array.from({ length: 7 }, (_, i) => buildRewardDay(i)),
};

describe('CreateDailyRewardDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateDailyRewardDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        isActive: false,
        displayName: 'July Daily Cycle',
        startDate: expect.any(Date),
        endDate: expect.any(Date),
        rewards: expect.arrayContaining([
          expect.objectContaining({
            date: expect.any(Date),
            rewardIds: [rewardId],
            rewardTitleText: 'Day 1 Reward',
            rewardAmtText: '100 Coins',
          }),
        ]),
      }),
    );
    expect(result.rewards).toHaveLength(7);
  });

  it('accepts a valid payload without optional isActive', async () => {
    const { isActive: _isActive, ...requiredOnly } = validCreatePayload;

    const result = await transformDto(CreateDailyRewardDto, requiredOnly);

    expect(result.displayName).toBe('July Daily Cycle');
    expect(result.isActive).toBeUndefined();
    expect(result.rewards).toHaveLength(7);
  });

  it('accepts optional bumperReward on a day', async () => {
    const payload = {
      ...validCreatePayload,
      rewards: validCreatePayload.rewards.map((day, index) =>
        index === 0
          ? {
              ...day,
              bumperReward: {
                bmpTitleText: 'Bumper Bonus',
                bmpAmtText: '500 Coins',
                bumperRewardIds: [rewardId],
              },
            }
          : day,
      ),
    };

    const result = await transformDto(CreateDailyRewardDto, payload);

    expect(result.rewards[0].bumperReward).toEqual(
      expect.objectContaining({
        bmpTitleText: 'Bumper Bonus',
        bmpAmtText: '500 Coins',
        bumperRewardIds: [rewardId],
      }),
    );
  });

  describe('required fields', () => {
    it.each(['startDate', 'endDate', 'displayName', 'rewards'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateDailyRewardDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when displayName is empty string', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          displayName: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when rewards has fewer than 7 days', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards: validCreatePayload.rewards.slice(0, 3),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when a reward day is missing rewardTitleText', async () => {
      const rewards = validCreatePayload.rewards.map((day, index) => {
        if (index !== 0) return day;
        const { rewardTitleText: _t, ...rest } = day;
        return rest;
      });

      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when rewardTitleText is empty string', async () => {
      const rewards = validCreatePayload.rewards.map((day, index) =>
        index === 0 ? { ...day, rewardTitleText: '' } : day,
      );

      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when rewardIds is empty array', async () => {
      const rewards = validCreatePayload.rewards.map((day, index) =>
        index === 0 ? { ...day, rewardIds: [] } : day,
      );

      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string displayName', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          displayName: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-boolean isActive', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          isActive: 'yes',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid startDate', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          startDate: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-array rewards', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards: 'seven-days',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string rewardIds entries', async () => {
      const rewards = validCreatePayload.rewards.map((day, index) =>
        index === 0 ? { ...day, rewardIds: [123] } : day,
      );

      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects unknown nested reward day properties', async () => {
      const rewards = validCreatePayload.rewards.map((day, index) =>
        index === 0 ? { ...day, extraDayField: true } : day,
      );

      await expect(
        transformDto(CreateDailyRewardDto, {
          ...validCreatePayload,
          rewards,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateDailyRewardDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateDailyRewardDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateDailyRewardDto, {
      displayName: 'Updated Cycle',
    });

    expect(result).toEqual({ displayName: 'Updated Cycle' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateDailyRewardDto, {
      isActive: true,
      displayName: 'Active Cycle',
    });

    expect(result).toEqual({
      isActive: true,
      displayName: 'Active Cycle',
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateDailyRewardDto, { displayName: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateDailyRewardDto, { isActive: 'true' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects rewards with fewer than 7 days on partial update', async () => {
    await expect(
      transformDto(UpdateDailyRewardDto, {
        rewards: validCreatePayload.rewards.slice(0, 2),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateDailyRewardDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
