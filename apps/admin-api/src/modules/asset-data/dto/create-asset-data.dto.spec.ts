import { BadRequestException, ValidationPipe } from '@nestjs/common';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../schemas/assetData.schema';
import { CreateAssetDataDto, UpdateAssetDataDto } from './create-asset-data.dto';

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
  assetName: 'Neon Underglow Blue',
  assetType: AssetType.NEON_UNDERGLOW,
  assetId: 101,
  description: 'A blue underglow effect',
  rarity: AssetRarity.RARE,
  isActive: true,
};

describe('CreateAssetDataDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateAssetDataDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        assetName: 'Neon Underglow Blue',
        assetType: AssetType.NEON_UNDERGLOW,
        assetId: 101,
        description: 'A blue underglow effect',
        rarity: AssetRarity.RARE,
        isActive: true,
      }),
    );
  });

  it('accepts a valid payload without optional fields', async () => {
    const {
      description: _description,
      rarity: _rarity,
      isActive: _isActive,
      ...requiredOnly
    } = validCreatePayload;

    const result = await transformDto(CreateAssetDataDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        assetName: 'Neon Underglow Blue',
        assetType: AssetType.NEON_UNDERGLOW,
        assetId: 101,
      }),
    );
    expect(result.description).toBeUndefined();
    expect(result.rarity).toBeUndefined();
    expect(result.isActive).toBeUndefined();
  });

  it('accepts currency asset with currencyType', async () => {
    const result = await transformDto(CreateAssetDataDto, {
      assetName: 'Soft Currency',
      assetType: AssetType.CURRENCY,
      currencyType: CurrencyType.COIN,
      assetId: 1,
    });

    expect(result).toEqual(
      expect.objectContaining({
        assetType: AssetType.CURRENCY,
        currencyType: CurrencyType.COIN,
        assetId: 1,
      }),
    );
  });

  it('transforms string assetId to number', async () => {
    const result = await transformDto(CreateAssetDataDto, {
      ...validCreatePayload,
      assetId: '55',
    });

    expect(result.assetId).toBe(55);
  });

  describe('required fields', () => {
    it.each(['assetName', 'assetType', 'assetId'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateAssetDataDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when assetName is empty string', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          assetName: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string assetName', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          assetName: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-numeric assetId', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          assetId: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects object assetId', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          assetId: { value: 1 },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects negative assetId', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          assetId: -1,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-boolean isActive', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          isActive: 'yes',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid AssetType values', async () => {
      const result = await transformDto(CreateAssetDataDto, {
        ...validCreatePayload,
        assetType: AssetType.CAR_MODEL,
      });

      expect(result.assetType).toBe(AssetType.CAR_MODEL);
    });

    it('rejects invalid assetType enum value', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          assetType: 'not_an_asset',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts valid AssetRarity values', async () => {
      const result = await transformDto(CreateAssetDataDto, {
        ...validCreatePayload,
        rarity: AssetRarity.LEGENDARY,
      });

      expect(result.rarity).toBe(AssetRarity.LEGENDARY);
    });

    it('rejects invalid rarity enum value', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          rarity: 'ultra',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid currencyType enum value', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          assetName: 'Coins',
          assetType: AssetType.CURRENCY,
          currencyType: 99,
          assetId: 1,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateAssetDataDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateAssetDataDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateAssetDataDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateAssetDataDto, {
      assetName: 'Updated Asset',
    });

    expect(result).toEqual({ assetName: 'Updated Asset' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateAssetDataDto, {
      rarity: AssetRarity.EPIC,
      isActive: false,
    });

    expect(result).toEqual({
      rarity: AssetRarity.EPIC,
      isActive: false,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateAssetDataDto, { assetName: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateAssetDataDto, { assetId: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateAssetDataDto, { assetType: 'invalid' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts nested plate metaData fields on partial update', async () => {
    const result = await transformDto(UpdateAssetDataDto, {
      metaData: {
        plateTier: 'ultra_rare',
        plateDistribution: 'auction',
        plateOwnershipModel: 'seasonal_lease',
        displayNumber: '9001',
        globalSupply: 1,
      },
    });

    expect(result.metaData).toEqual(
      expect.objectContaining({
        plateTier: 'ultra_rare',
        plateDistribution: 'auction',
        plateOwnershipModel: 'seasonal_lease',
        displayNumber: '9001',
        globalSupply: 1,
      }),
    );
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateAssetDataDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
