import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateCarDto, UpdateCarDto } from './create-car.dto';
import { CarStatus } from '../schemas/car.schema';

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
  name: 'Drift Racer',
  topSpeed: 180,
  breaking: 70,
  fuel: 100,
  unlockedAtLevel: 1,
  assetId: 101,
  status: CarStatus.ACTIVE,
};

describe('CreateCarDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateCarDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Drift Racer',
        topSpeed: 180,
        breaking: 70,
        fuel: 100,
        unlockedAtLevel: 1,
        assetId: 101,
        status: CarStatus.ACTIVE,
      }),
    );
  });

  it('accepts a valid payload without optional status', async () => {
    const { status: _status, ...requiredOnly } = validCreatePayload;

    const result = await transformDto(CreateCarDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Drift Racer',
        topSpeed: 180,
        breaking: 70,
        fuel: 100,
        unlockedAtLevel: 1,
        assetId: 101,
      }),
    );
    expect(result.status).toBeUndefined();
  });

  describe('required fields', () => {
    it.each([
      'name',
      'topSpeed',
      'breaking',
      'fuel',
      'unlockedAtLevel',
      'assetId',
    ] as const)('rejects when %s is missing', async (field) => {
      const payload = { ...validCreatePayload };
      delete payload[field];

      await expect(
        transformDto(CreateCarDto, payload),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when name is empty string', async () => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          name: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string name', async () => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          name: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'topSpeed',
      'breaking',
      'fuel',
      'unlockedAtLevel',
      'assetId',
    ] as const)('rejects non-numeric %s', async (field) => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          [field]: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'topSpeed',
      'breaking',
      'fuel',
      'unlockedAtLevel',
      'assetId',
    ] as const)('rejects boolean %s', async (field) => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          [field]: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid CarStatus values', async () => {
      const inactive = await transformDto(CreateCarDto, {
        ...validCreatePayload,
        status: CarStatus.NOTACTIVE,
      });
      const active = await transformDto(CreateCarDto, {
        ...validCreatePayload,
        status: CarStatus.ACTIVE,
      });
      const deleted = await transformDto(CreateCarDto, {
        ...validCreatePayload,
        status: CarStatus.DELETED,
      });

      expect(inactive.status).toBe(CarStatus.NOTACTIVE);
      expect(active.status).toBe(CarStatus.ACTIVE);
      expect(deleted.status).toBe(CarStatus.DELETED);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          status: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum status string', async () => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          status: 'NOT_A_STATUS',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateCarDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateCarDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateCarDto, { name: 'Updated' });

    expect(result).toEqual({ name: 'Updated' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateCarDto, {
      topSpeed: 200,
      status: CarStatus.NOTACTIVE,
    });

    expect(result).toEqual({
      topSpeed: 200,
      status: CarStatus.NOTACTIVE,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateCarDto, { name: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateCarDto, { topSpeed: 'fast' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateCarDto, { status: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateCarDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
