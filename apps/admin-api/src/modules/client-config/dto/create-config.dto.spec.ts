import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdateRequired } from '../schemas/client-config.schema';
import { CreateClientConfigDto } from './create-config.dto';
import { UpdateClientConfigDto } from './update-config.dto';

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
  clientBuildVersion: 42,
  updateRequired: UpdateRequired.NOT_REQUIRED,
  underMaintenance: {
    currentStatus: false,
    upcomingStatus: false,
    message: 'All systems operational',
  },
};

describe('CreateClientConfigDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateClientConfigDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        clientBuildVersion: 42,
        updateRequired: UpdateRequired.NOT_REQUIRED,
        underMaintenance: expect.objectContaining({
          currentStatus: false,
          upcomingStatus: false,
          message: 'All systems operational',
        }),
      }),
    );
  });

  describe('required fields', () => {
    it.each(['clientBuildVersion', 'updateRequired', 'underMaintenance'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateClientConfigDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each(['currentStatus', 'upcomingStatus', 'message'] as const)(
      'rejects when underMaintenance.%s is missing',
      async (field) => {
        const underMaintenance = { ...validCreatePayload.underMaintenance };
        delete underMaintenance[field];

        await expect(
          transformDto(CreateClientConfigDto, {
            ...validCreatePayload,
            underMaintenance,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when underMaintenance.message is empty string', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          underMaintenance: {
            ...validCreatePayload.underMaintenance,
            message: '',
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-numeric clientBuildVersion', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          clientBuildVersion: 'forty-two',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects boolean clientBuildVersion', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          clientBuildVersion: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-boolean underMaintenance.currentStatus', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          underMaintenance: {
            ...validCreatePayload.underMaintenance,
            currentStatus: 'yes',
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-string underMaintenance.message', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          underMaintenance: {
            ...validCreatePayload.underMaintenance,
            message: 123,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-object underMaintenance', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          underMaintenance: 'maintenance',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid UpdateRequired values', async () => {
      const notRequired = await transformDto(CreateClientConfigDto, {
        ...validCreatePayload,
        updateRequired: UpdateRequired.NOT_REQUIRED,
      });
      const required = await transformDto(CreateClientConfigDto, {
        ...validCreatePayload,
        updateRequired: UpdateRequired.UPDATE_REQUIRED,
      });

      expect(notRequired.updateRequired).toBe(UpdateRequired.NOT_REQUIRED);
      expect(required.updateRequired).toBe(UpdateRequired.UPDATE_REQUIRED);
    });

    it('rejects invalid updateRequired enum value', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          updateRequired: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum updateRequired string', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          updateRequired: 'REQUIRED',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects unknown nested underMaintenance properties', async () => {
      await expect(
        transformDto(CreateClientConfigDto, {
          ...validCreatePayload,
          underMaintenance: {
            ...validCreatePayload.underMaintenance,
            extraNested: true,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateClientConfigDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateClientConfigDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateClientConfigDto, {
      clientBuildVersion: 99,
    });

    expect(result).toEqual({ clientBuildVersion: 99 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateClientConfigDto, {
      updateRequired: UpdateRequired.UPDATE_REQUIRED,
      underMaintenance: {
        currentStatus: true,
        message: 'Scheduled maintenance',
      },
    });

    expect(result).toEqual({
      updateRequired: UpdateRequired.UPDATE_REQUIRED,
      underMaintenance: {
        currentStatus: true,
        message: 'Scheduled maintenance',
      },
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateClientConfigDto, {
        underMaintenance: { message: '' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateClientConfigDto, {
        clientBuildVersion: 'ninety-nine',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateClientConfigDto, { updateRequired: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateClientConfigDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
