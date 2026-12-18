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

/**
 * A car row is name + asset id + status + default decal geometry. Top speed,
 * power, brake and weight are model properties (GDD Car Properties &
 * Attributes), not fields of the admin car row, and there is no "deleted"
 * status: a car is active or not active.
 */
const validCreatePayload = {
  name: 'Drift Racer',
  assetId: 101,
  status: CarStatus.ACTIVE,
};

describe('CreateCarDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateCarDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        name: 'Drift Racer',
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
        assetId: 101,
      }),
    );
    expect(result.status).toBeUndefined();
  });

  describe('required fields', () => {
    it.each(['name', 'assetId'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateCarDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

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

    it.each(['assetId'] as const)('rejects non-numeric %s', async (field) => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          [field]: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['assetId'] as const)('rejects boolean %s', async (field) => {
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

      expect(inactive.status).toBe(CarStatus.NOTACTIVE);
      expect(active.status).toBe(CarStatus.ACTIVE);
    });

    it('rejects the removed deleted status (2)', async () => {
      await expect(
        transformDto(CreateCarDto, { ...validCreatePayload, status: 2 }),
      ).rejects.toBeInstanceOf(BadRequestException);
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

  describe('default decal geometry', () => {
    it('accepts a valid geometry list', async () => {
      const result = await transformDto(CreateCarDto, {
        ...validCreatePayload,
        defaultDecalGeometry: [{ location: 0, radius: 12, angle: 45 }],
      });

      expect(result.defaultDecalGeometry).toHaveLength(1);
    });

    it('rejects a bad location or a negative radius', async () => {
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          defaultDecalGeometry: [{ location: 9, radius: 12, angle: 45 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        transformDto(CreateCarDto, {
          ...validCreatePayload,
          defaultDecalGeometry: [{ location: 0, radius: -1, angle: 45 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it.each(['topSpeed', 'breaking', 'fuel', 'unlockedAtLevel'])(
      'rejects the removed field %s',
      async (field) => {
        await expect(
          transformDto(CreateCarDto, { ...validCreatePayload, [field]: 1 }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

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
      name: 'Updated',
      status: CarStatus.NOTACTIVE,
    });

    expect(result).toEqual({
      name: 'Updated',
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
      transformDto(UpdateCarDto, { assetId: 'fast' }),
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
