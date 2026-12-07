import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import { AchievementStatus } from '../schemas/achievement.schema';
import { RequiredTask } from '../types/required-task.type';
import { CreateAchievementDto, UpdateAchievementDto } from './achievement.dto';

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

const validRewardId = new Types.ObjectId().toHexString();
const validGameModeId = new Types.ObjectId().toHexString();

const validCreatePayload = {
  name: 'Win Streak Master',
  gameMode: validGameModeId,
  requiredTask: RequiredTask.WIN_IN_A_ROW,
  requiredAmount: 5,
  rewardId: validRewardId,
  status: AchievementStatus.ACTIVE,
};

describe('CreateAchievementDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateAchievementDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Win Streak Master',
        gameMode: validGameModeId,
        requiredTask: RequiredTask.WIN_IN_A_ROW,
        requiredAmount: 5,
        rewardId: validRewardId,
        status: AchievementStatus.ACTIVE,
      }),
    );
  });

  it('accepts a valid payload without optional fields', async () => {
    const {
      gameMode: _gameMode,
      status: _status,
      ...requiredOnly
    } = validCreatePayload;

    const result = await transformDto(CreateAchievementDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Win Streak Master',
        requiredTask: RequiredTask.WIN_IN_A_ROW,
        requiredAmount: 5,
        rewardId: validRewardId,
      }),
    );
    expect(result.gameMode).toBeUndefined();
    expect(result.status).toBeUndefined();
  });

  it('accepts null gameMode', async () => {
    const result = await transformDto(CreateAchievementDto, {
      ...validCreatePayload,
      gameMode: null,
    });

    expect(result.gameMode).toBeNull();
  });

  describe('required fields', () => {
    it.each(['name', 'requiredTask', 'requiredAmount', 'rewardId'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateAchievementDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when name is empty string', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          name: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string name', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          name: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-numeric requiredAmount', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          requiredAmount: 'five',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-positive requiredAmount', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          requiredAmount: 0,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid rewardId mongo id', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          rewardId: 'not-an-object-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid gameMode mongo id', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          gameMode: 'bad-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid RequiredTask values', async () => {
      const result = await transformDto(CreateAchievementDto, {
        ...validCreatePayload,
        requiredTask: RequiredTask.DRIFT_POINTS,
      });

      expect(result.requiredTask).toBe(RequiredTask.DRIFT_POINTS);
    });

    it('rejects invalid requiredTask enum value', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          requiredTask: 'Not A Real Task',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts valid AchievementStatus values', async () => {
      const inactive = await transformDto(CreateAchievementDto, {
        ...validCreatePayload,
        status: AchievementStatus.INACTIVE,
      });
      const active = await transformDto(CreateAchievementDto, {
        ...validCreatePayload,
        status: AchievementStatus.ACTIVE,
      });

      expect(inactive.status).toBe(AchievementStatus.INACTIVE);
      expect(active.status).toBe(AchievementStatus.ACTIVE);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          status: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateAchievementDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateAchievementDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateAchievementDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateAchievementDto, {
      name: 'Updated Achievement',
    });

    expect(result).toEqual({ name: 'Updated Achievement' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateAchievementDto, {
      requiredAmount: 10,
      status: AchievementStatus.INACTIVE,
    });

    expect(result).toEqual({
      requiredAmount: 10,
      status: AchievementStatus.INACTIVE,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateAchievementDto, { name: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateAchievementDto, { requiredAmount: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateAchievementDto, { requiredTask: 'Nope' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateAchievementDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
