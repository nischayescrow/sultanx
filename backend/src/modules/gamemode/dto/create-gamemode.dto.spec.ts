import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateGameModeDto, UpdateGameModeDto } from './create-gamemode.dto';
import { GameModeStatus } from '../schemas/gameMode.schema';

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
  name: 'Race Mode',
  identity: 'race',
  purpose: 'Compete for best lap',
  map: 'track-01',
  players: 4,
  status: GameModeStatus.ACTIVE,
};

describe('CreateGameModeDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateGameModeDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Race Mode',
        identity: 'race',
        purpose: 'Compete for best lap',
        map: 'track-01',
        players: 4,
        status: GameModeStatus.ACTIVE,
      }),
    );
  });

  it('accepts a valid payload without optional fields', async () => {
    const { map: _map, status: _status, ...requiredOnly } = validCreatePayload;

    const result = await transformDto(CreateGameModeDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Race Mode',
        identity: 'race',
        purpose: 'Compete for best lap',
        players: 4,
      }),
    );
    expect(result.map).toBeUndefined();
    expect(result.status).toBeUndefined();
  });

  it('coerces numeric string players via transform', async () => {
    const result = await transformDto(CreateGameModeDto, {
      ...validCreatePayload,
      players: '8',
    });

    expect(result.players).toBe(8);
  });

  describe('required fields', () => {
    it.each(['name', 'identity', 'purpose', 'players'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateGameModeDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['name', 'identity', 'purpose'] as const)(
      'rejects when %s is empty string',
      async (field) => {
        await expect(
          transformDto(CreateGameModeDto, {
            ...validCreatePayload,
            [field]: '',
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );
  });

  describe('wrong types', () => {
    it('rejects non-string name', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          name: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string identity', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          identity: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string purpose', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          purpose: { en: 'Compete' },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-numeric players', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          players: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-integer players', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          players: 2.5,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects players below Min(1)', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          players: 0,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string map when provided', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          map: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid GameModeStatus values', async () => {
      const inactive = await transformDto(CreateGameModeDto, {
        ...validCreatePayload,
        status: GameModeStatus.NOTACTIVE,
      });
      const active = await transformDto(CreateGameModeDto, {
        ...validCreatePayload,
        status: GameModeStatus.ACTIVE,
      });

      expect(inactive.status).toBe(GameModeStatus.NOTACTIVE);
      expect(active.status).toBe(GameModeStatus.ACTIVE);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          status: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-numeric status', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          status: 'ACTIVE',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateGameModeDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateGameModeDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateGameModeDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateGameModeDto, { name: 'Updated' });

    expect(result).toEqual({ name: 'Updated' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateGameModeDto, {
      purpose: 'Updated purpose',
      status: GameModeStatus.NOTACTIVE,
    });

    expect(result).toEqual({
      purpose: 'Updated purpose',
      status: GameModeStatus.NOTACTIVE,
    });
  });

  it.each([
    ['players', 2],
    ['identity', 'DriftDual'],
    ['sessionTime', 3],
  ])(
    'rejects %s: ids and design values are fixed (Lobby_Config R2)',
    async (field, value) => {
      await expect(
        transformDto(UpdateGameModeDto, { [field]: value }),
      ).rejects.toThrow();
    },
  );

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateGameModeDto, { players: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateGameModeDto, { status: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateGameModeDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
