import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  CreateGameOpenDto,
  UpdateGameOpenDto,
} from './create-game-open.dto';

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
  lastOpenedAt: '2026-07-16T12:00:00.000Z',
};

describe('CreateGameOpenDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateGameOpenDto, validCreatePayload);

    expect(result.userId).toBe(validCreatePayload.userId);
    expect(result.lastOpenedAt).toBeInstanceOf(Date);
    expect(result.lastOpenedAt.toISOString()).toBe(
      validCreatePayload.lastOpenedAt,
    );
  });

  it('accepts a Date instance for lastOpenedAt', async () => {
    const lastOpenedAt = new Date('2026-01-01T00:00:00.000Z');
    const result = await transformDto(CreateGameOpenDto, {
      userId: validCreatePayload.userId,
      lastOpenedAt,
    });

    expect(result.lastOpenedAt).toBeInstanceOf(Date);
    expect(result.lastOpenedAt.toISOString()).toBe(lastOpenedAt.toISOString());
  });

  describe('required fields', () => {
    it.each(['userId', 'lastOpenedAt'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateGameOpenDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when userId is empty string', async () => {
      await expect(
        transformDto(CreateGameOpenDto, {
          ...validCreatePayload,
          userId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string userId', async () => {
      await expect(
        transformDto(CreateGameOpenDto, {
          ...validCreatePayload,
          userId: 12345,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid MongoId userId', async () => {
      await expect(
        transformDto(CreateGameOpenDto, {
          ...validCreatePayload,
          userId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid lastOpenedAt date string', async () => {
      await expect(
        transformDto(CreateGameOpenDto, {
          ...validCreatePayload,
          lastOpenedAt: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects object lastOpenedAt', async () => {
      await expect(
        transformDto(CreateGameOpenDto, {
          ...validCreatePayload,
          lastOpenedAt: { year: 2026 },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateGameOpenDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateGameOpenDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateGameOpenDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateGameOpenDto, {
      lastOpenedAt: '2026-08-01T00:00:00.000Z',
    });

    expect(result.lastOpenedAt).toBeInstanceOf(Date);
    expect(result.lastOpenedAt!.toISOString()).toBe(
      '2026-08-01T00:00:00.000Z',
    );
  });

  it('accepts multiple partial fields', async () => {
    const userId = new Types.ObjectId().toHexString();
    const result = await transformDto(UpdateGameOpenDto, {
      userId,
      lastOpenedAt: '2026-09-01T00:00:00.000Z',
    });

    expect(result.userId).toBe(userId);
    expect(result.lastOpenedAt).toBeInstanceOf(Date);
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateGameOpenDto, { userId: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateGameOpenDto, { lastOpenedAt: 'bad-date' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateGameOpenDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
