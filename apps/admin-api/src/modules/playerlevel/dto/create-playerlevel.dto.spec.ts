import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  CreatePlayerlevelDto,
  UpdatePlayerlevelDto,
} from './create-playerlevel.dto';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';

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
  level: 5,
  xpToLevel: 1000,
  displayName: 'Rookie',
  rewardId: '507f1f77bcf86cd799439011',
  status: PlayerLevelStatus.ACTIVE,
};

describe('CreatePlayerlevelDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreatePlayerlevelDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        level: 5,
        xpToLevel: 1000,
        displayName: 'Rookie',
        rewardId: '507f1f77bcf86cd799439011',
        status: PlayerLevelStatus.ACTIVE,
      }),
    );
  });

  it('accepts a valid payload without optional status', async () => {
    const { status: _status, ...requiredOnly } = validCreatePayload;

    const result = await transformDto(CreatePlayerlevelDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        level: 5,
        xpToLevel: 1000,
        displayName: 'Rookie',
        rewardId: '507f1f77bcf86cd799439011',
      }),
    );
    expect(result.status).toBeUndefined();
  });

  it('coerces numeric string level and xpToLevel via transform', async () => {
    const result = await transformDto(CreatePlayerlevelDto, {
      ...validCreatePayload,
      level: '12',
      xpToLevel: '2500',
    });

    expect(result.level).toBe(12);
    expect(result.xpToLevel).toBe(2500);
  });

  describe('required fields', () => {
    it.each(['level', 'xpToLevel', 'displayName', 'rewardId'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreatePlayerlevelDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['displayName', 'rewardId'] as const)(
      'rejects when %s is empty string',
      async (field) => {
        await expect(
          transformDto(CreatePlayerlevelDto, {
            ...validCreatePayload,
            [field]: '',
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );
  });

  describe('wrong types', () => {
    it.each(['displayName', 'rewardId'] as const)(
      'rejects non-string %s',
      async (field) => {
        await expect(
          transformDto(CreatePlayerlevelDto, {
            ...validCreatePayload,
            [field]: 123,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['level', 'xpToLevel'] as const)(
      'rejects non-numeric %s',
      async (field) => {
        await expect(
          transformDto(CreatePlayerlevelDto, {
            ...validCreatePayload,
            [field]: 'many',
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['level', 'xpToLevel'] as const)(
      'rejects non-integer %s',
      async (field) => {
        await expect(
          transformDto(CreatePlayerlevelDto, {
            ...validCreatePayload,
            [field]: 2.5,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects level below Min(1)', async () => {
      await expect(
        transformDto(CreatePlayerlevelDto, {
          ...validCreatePayload,
          level: 0,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects xpToLevel below Min(0)', async () => {
      await expect(
        transformDto(CreatePlayerlevelDto, {
          ...validCreatePayload,
          xpToLevel: -1,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid PlayerLevelStatus values', async () => {
      const inactive = await transformDto(CreatePlayerlevelDto, {
        ...validCreatePayload,
        status: PlayerLevelStatus.NOTACTIVE,
      });
      const active = await transformDto(CreatePlayerlevelDto, {
        ...validCreatePayload,
        status: PlayerLevelStatus.ACTIVE,
      });
      const deleted = await transformDto(CreatePlayerlevelDto, {
        ...validCreatePayload,
        status: PlayerLevelStatus.DELETED,
      });

      expect(inactive.status).toBe(PlayerLevelStatus.NOTACTIVE);
      expect(active.status).toBe(PlayerLevelStatus.ACTIVE);
      expect(deleted.status).toBe(PlayerLevelStatus.DELETED);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreatePlayerlevelDto, {
          ...validCreatePayload,
          status: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum status string', async () => {
      await expect(
        transformDto(CreatePlayerlevelDto, {
          ...validCreatePayload,
          status: 'NOT_A_STATUS',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreatePlayerlevelDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdatePlayerlevelDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdatePlayerlevelDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdatePlayerlevelDto, {
      displayName: 'Veteran',
    });

    expect(result).toEqual({ displayName: 'Veteran' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdatePlayerlevelDto, {
      xpToLevel: 2000,
      status: PlayerLevelStatus.NOTACTIVE,
    });

    expect(result).toEqual({
      xpToLevel: 2000,
      status: PlayerLevelStatus.NOTACTIVE,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdatePlayerlevelDto, { displayName: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdatePlayerlevelDto, { level: 'high' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdatePlayerlevelDto, { status: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdatePlayerlevelDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
