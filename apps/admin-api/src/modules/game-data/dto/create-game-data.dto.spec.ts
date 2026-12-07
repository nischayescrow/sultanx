import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import { GameDataSource } from '../schemas/gameData.schema';
import { CreateGameDataDto, UpdateGameDataDto } from './create-game-data.dto';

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
  source: GameDataSource.DEFAULT_SYSTEM,
  assetRefId: new Types.ObjectId().toHexString(),
  quantity: 5,
  isConsumable: true,
  isTradable: false,
  expiresAt: '2026-12-31T23:59:59.000Z',
  comboItems: [
    {
      assetRefId: new Types.ObjectId().toHexString(),
      quantity: 2,
    },
  ],
  isActive: true,
};

describe('CreateGameDataDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateGameDataDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        source: GameDataSource.DEFAULT_SYSTEM,
        assetRefId: validCreatePayload.assetRefId,
        quantity: 5,
        isConsumable: true,
        isTradable: false,
        expiresAt: '2026-12-31T23:59:59.000Z',
        isActive: true,
        comboItems: validCreatePayload.comboItems,
      }),
    );
  });

  it('accepts a valid payload without optional fields', async () => {
    const {
      isConsumable: _ic,
      isTradable: _it,
      expiresAt: _ea,
      comboItems: _ci,
      isActive: _ia,
      ...requiredOnly
    } = validCreatePayload;

    const result = await transformDto(CreateGameDataDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        source: GameDataSource.DEFAULT_SYSTEM,
        assetRefId: validCreatePayload.assetRefId,
        quantity: 5,
      }),
    );
    expect(result.isConsumable).toBeUndefined();
    expect(result.comboItems).toBeUndefined();
  });

  describe('required fields', () => {
    it.each(['source', 'assetRefId', 'quantity'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateGameDataDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when assetRefId is empty string', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          assetRefId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid MongoId assetRefId', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          assetRefId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('optional fields', () => {
    it('rejects quantity below 1', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          quantity: 0,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid expiresAt date string', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          expiresAt: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid comboItems.assetRefId', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          comboItems: [{ assetRefId: 'bad-id', quantity: 1 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects empty comboItems array', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          comboItems: [],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid GameDataSource values', async () => {
      const store = await transformDto(CreateGameDataDto, {
        ...validCreatePayload,
        source: GameDataSource.STORE_SYSTEM,
      });
      const reward = await transformDto(CreateGameDataDto, {
        ...validCreatePayload,
        source: GameDataSource.REWARD_SYSTEM,
      });

      expect(store.source).toBe(GameDataSource.STORE_SYSTEM);
      expect(reward.source).toBe(GameDataSource.REWARD_SYSTEM);
    });

    it('rejects invalid source enum value', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          source: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum source string', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          source: 'NOT_A_SOURCE',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateGameDataDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateGameDataDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateGameDataDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateGameDataDto, { quantity: 10 });

    expect(result).toEqual({ quantity: 10 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateGameDataDto, {
      quantity: 3,
      isActive: false,
      source: GameDataSource.STORE_SYSTEM,
    });

    expect(result).toEqual({
      quantity: 3,
      isActive: false,
      source: GameDataSource.STORE_SYSTEM,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateGameDataDto, { assetRefId: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateGameDataDto, { quantity: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateGameDataDto, { source: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateGameDataDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
