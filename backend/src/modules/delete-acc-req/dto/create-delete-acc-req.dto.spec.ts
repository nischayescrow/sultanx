import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './create-delete-acc-req.dto';
import { DeleteAccReqStatus } from '../schemas/delete-acc-req.schema';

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

const validUserId = new Types.ObjectId().toHexString();
const validCreatePayload = {
  userId: validUserId,
  deleteAt: '2026-12-31T00:00:00.000Z',
  status: DeleteAccReqStatus.PENDING,
  requestedAt: '2026-07-16T00:00:00.000Z',
};

describe('CreateDeleteAccReqDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(
      CreateDeleteAccReqDto,
      validCreatePayload,
    );

    expect(result).toEqual(
      expect.objectContaining({
        userId: validUserId,
        status: DeleteAccReqStatus.PENDING,
      }),
    );
    expect(result.deleteAt).toBeInstanceOf(Date);
    expect(result.requestedAt).toBeInstanceOf(Date);
  });

  it('accepts a valid payload with only required fields', async () => {
    const result = await transformDto(CreateDeleteAccReqDto, {
      userId: validUserId,
      deleteAt: '2026-12-31T00:00:00.000Z',
    });

    expect(result.userId).toBe(validUserId);
    expect(result.deleteAt).toBeInstanceOf(Date);
    expect(result.status).toBeUndefined();
  });

  describe('required fields', () => {
    it.each(['userId', 'deleteAt'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateDeleteAccReqDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when userId is empty string', async () => {
      await expect(
        transformDto(CreateDeleteAccReqDto, {
          ...validCreatePayload,
          userId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects invalid MongoId userId', async () => {
      await expect(
        transformDto(CreateDeleteAccReqDto, {
          ...validCreatePayload,
          userId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-date deleteAt', async () => {
      await expect(
        transformDto(CreateDeleteAccReqDto, {
          ...validCreatePayload,
          deleteAt: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-date requestedAt', async () => {
      await expect(
        transformDto(CreateDeleteAccReqDto, {
          ...validCreatePayload,
          requestedAt: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid DeleteAccReqStatus values', async () => {
      const cancelled = await transformDto(CreateDeleteAccReqDto, {
        userId: validUserId,
        deleteAt: '2026-12-31T00:00:00.000Z',
        status: DeleteAccReqStatus.CANCELLED,
      });
      const completed = await transformDto(CreateDeleteAccReqDto, {
        userId: validUserId,
        deleteAt: '2026-12-31T00:00:00.000Z',
        status: DeleteAccReqStatus.COMPLETED,
      });

      expect(cancelled.status).toBe(DeleteAccReqStatus.CANCELLED);
      expect(completed.status).toBe(DeleteAccReqStatus.COMPLETED);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreateDeleteAccReqDto, {
          ...validCreatePayload,
          status: 'not-a-status',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateDeleteAccReqDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateDeleteAccReqDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateDeleteAccReqDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateDeleteAccReqDto, {
      status: DeleteAccReqStatus.CANCELLED,
    });

    expect(result).toEqual({ status: DeleteAccReqStatus.CANCELLED });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateDeleteAccReqDto, {
      status: DeleteAccReqStatus.COMPLETED,
      deletedAt: '2026-08-01T00:00:00.000Z',
    });

    expect(result.status).toBe(DeleteAccReqStatus.COMPLETED);
    expect(result.deletedAt).toBeInstanceOf(Date);
  });

  it('still validates provided fields (invalid MongoId)', async () => {
    await expect(
      transformDto(UpdateDeleteAccReqDto, { userId: 'bad' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates provided fields (invalid enum)', async () => {
    await expect(
      transformDto(UpdateDeleteAccReqDto, { status: 'nope' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateDeleteAccReqDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
