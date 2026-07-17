import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../../asset-data/schemas/assetData.schema';
import { GameDataSource } from '../../game-data/schemas/gameData.schema';
import { GameDataTrxnType } from '../schemas/game-data-transaction.schema';
import {
  CreateGameDataTrxnDto,
  UpdateGameDataTrxnDto,
} from './create-game-data-transaction.dto';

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
  source: GameDataSource.STORE_SYSTEM,
  assetName: 'Neon Underglow Pack',
  assetType: AssetType.NEON_UNDERGLOW,
  assetId: 501,
  assetDescription: 'Bright neon underglow',
  rarity: AssetRarity.RARE,
  quantity: 2,
  transactionType: GameDataTrxnType.CREDIT,
  isConsumable: false,
  isTradable: true,
  expiresAt: '2026-12-31T23:59:59.000Z',
};

describe('CreateGameDataTrxnDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(
      CreateGameDataTrxnDto,
      validCreatePayload,
    );

    expect(result).toEqual(
      expect.objectContaining({
        userId: validCreatePayload.userId,
        source: GameDataSource.STORE_SYSTEM,
        assetName: 'Neon Underglow Pack',
        assetType: AssetType.NEON_UNDERGLOW,
        assetId: 501,
        assetDescription: 'Bright neon underglow',
        rarity: AssetRarity.RARE,
        quantity: 2,
        transactionType: GameDataTrxnType.CREDIT,
        isConsumable: false,
        isTradable: true,
        expiresAt: expect.any(Date),
      }),
    );
  });

  it('accepts a valid currency payload', async () => {
    const result = await transformDto(CreateGameDataTrxnDto, {
      userId: validCreatePayload.userId,
      source: GameDataSource.REWARD_SYSTEM,
      assetName: 'Coins',
      assetType: AssetType.CURRENCY,
      currencyType: CurrencyType.COIN,
      assetId: 1,
      quantity: 100,
      transactionType: GameDataTrxnType.CREDIT,
    });

    expect(result).toEqual(
      expect.objectContaining({
        assetType: AssetType.CURRENCY,
        currencyType: CurrencyType.COIN,
        quantity: 100,
      }),
    );
  });

  it('accepts a valid payload without optional fields', async () => {
    const {
      currencyType: _ct,
      assetDescription: _ad,
      rarity: _r,
      transactionType: _tt,
      isConsumable: _ic,
      isTradable: _it,
      expiresAt: _ea,
      ...requiredOnly
    } = validCreatePayload as typeof validCreatePayload & {
      currencyType?: CurrencyType;
    };

    const result = await transformDto(CreateGameDataTrxnDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        userId: validCreatePayload.userId,
        source: GameDataSource.STORE_SYSTEM,
        assetName: 'Neon Underglow Pack',
        assetType: AssetType.NEON_UNDERGLOW,
        assetId: 501,
        quantity: 2,
      }),
    );
    expect(result.transactionType).toBeUndefined();
    expect(result.rarity).toBeUndefined();
  });

  describe('required fields', () => {
    it.each([
      'userId',
      'source',
      'assetName',
      'assetType',
      'assetId',
      'quantity',
    ] as const)('rejects when %s is missing', async (field) => {
      const payload = { ...validCreatePayload };
      delete payload[field];

      await expect(
        transformDto(CreateGameDataTrxnDto, payload),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when userId is empty string', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          userId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when assetName is empty string', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          assetName: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects invalid MongoId userId', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          userId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string assetName', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          assetName: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-integer assetId', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          assetId: 1.5,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-numeric quantity', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          quantity: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects quantity below Min(1)', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          quantity: 0,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-boolean isConsumable', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          isConsumable: 'yes',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects object expiresAt', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          expiresAt: { year: 2026 },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid GameDataSource values', async () => {
      const reward = await transformDto(CreateGameDataTrxnDto, {
        ...validCreatePayload,
        source: GameDataSource.REWARD_SYSTEM,
      });

      expect(reward.source).toBe(GameDataSource.REWARD_SYSTEM);
    });

    it('rejects invalid source enum value', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          source: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid assetType enum value', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          assetType: 'not_a_type',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid transactionType enum value', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          transactionType: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid rarity enum value', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          rarity: 'ultra',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid currencyType enum value', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          assetType: AssetType.CURRENCY,
          currencyType: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateGameDataTrxnDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateGameDataTrxnDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateGameDataTrxnDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateGameDataTrxnDto, {
      quantity: 5,
    });

    expect(result).toEqual({ quantity: 5 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateGameDataTrxnDto, {
      quantity: 3,
      transactionType: GameDataTrxnType.DEBIT,
      rarity: AssetRarity.EPIC,
    });

    expect(result).toEqual({
      quantity: 3,
      transactionType: GameDataTrxnType.DEBIT,
      rarity: AssetRarity.EPIC,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateGameDataTrxnDto, { assetName: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateGameDataTrxnDto, { quantity: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateGameDataTrxnDto, { source: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateGameDataTrxnDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
