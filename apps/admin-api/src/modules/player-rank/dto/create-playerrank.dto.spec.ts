import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  CreatePlayerRankDto,
  UpdatePlayerRankDto,
} from './create-playerrank.dto';
import { PlayerRankStatus } from '../schemas/player-rank.schema';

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
  rank: 5,
  xpToRank: 1000,
  displayName: 'Salik',
  rewardId: '507f1f77bcf86cd799439011',
  status: PlayerRankStatus.ACTIVE,
};

describe('CreatePlayerRankDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreatePlayerRankDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        rank: 5,
        xpToRank: 1000,
        displayName: 'Salik',
        rewardId: '507f1f77bcf86cd799439011',
        status: PlayerRankStatus.ACTIVE,
      }),
    );
  });

  it('accepts a valid payload without optional status', async () => {
    const { status: _status, ...requiredOnly } = validCreatePayload;

    const result = await transformDto(CreatePlayerRankDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        rank: 5,
        xpToRank: 1000,
        displayName: 'Salik',
        rewardId: '507f1f77bcf86cd799439011',
      }),
    );
    expect(result.status).toBeUndefined();
  });

  describe('required fields', () => {
    it.each(['rank', 'xpToRank', 'displayName', 'rewardId'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreatePlayerRankDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when displayName is empty string', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          displayName: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when rewardId is empty string', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          rewardId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string displayName', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          displayName: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['rank', 'xpToRank'] as const)(
      'rejects non-numeric %s',
      async (field) => {
        await expect(
          transformDto(CreatePlayerRankDto, {
            ...validCreatePayload,
            [field]: 'many',
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['rank', 'xpToRank'] as const)(
      'rejects zero %s (IsPositive)',
      async (field) => {
        await expect(
          transformDto(CreatePlayerRankDto, {
            ...validCreatePayload,
            [field]: 0,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['rank', 'xpToRank'] as const)(
      'rejects negative %s',
      async (field) => {
        await expect(
          transformDto(CreatePlayerRankDto, {
            ...validCreatePayload,
            [field]: -1,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects invalid MongoId rewardId', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          rewardId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid PlayerRankStatus values', async () => {
      const inactive = await transformDto(CreatePlayerRankDto, {
        ...validCreatePayload,
        status: PlayerRankStatus.NOTACTIVE,
      });
      const active = await transformDto(CreatePlayerRankDto, {
        ...validCreatePayload,
        status: PlayerRankStatus.ACTIVE,
      });
      const deleted = await transformDto(CreatePlayerRankDto, {
        ...validCreatePayload,
        status: PlayerRankStatus.DELETED,
      });

      expect(inactive.status).toBe(PlayerRankStatus.NOTACTIVE);
      expect(active.status).toBe(PlayerRankStatus.ACTIVE);
      expect(deleted.status).toBe(PlayerRankStatus.DELETED);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          status: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum status string', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          status: 'NOT_A_STATUS',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreatePlayerRankDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdatePlayerRankDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdatePlayerRankDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdatePlayerRankDto, {
      displayName: 'Updated',
    });

    expect(result).toEqual({ displayName: 'Updated' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdatePlayerRankDto, {
      xpToRank: 2000,
      status: PlayerRankStatus.NOTACTIVE,
    });

    expect(result).toEqual({
      xpToRank: 2000,
      status: PlayerRankStatus.NOTACTIVE,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdatePlayerRankDto, { displayName: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdatePlayerRankDto, { xpToRank: 'lots' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdatePlayerRankDto, { status: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdatePlayerRankDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
