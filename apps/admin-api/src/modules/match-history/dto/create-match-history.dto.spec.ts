import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import { MatchStatus } from '../schemas/match-history.schema';
import {
  CreateMatchHistoryDto,
  UpdateMatchHistoryDto,
} from './create-match-history.dto';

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

const validGameModeId = new Types.ObjectId().toHexString();
const startedAtIso = '2026-07-16T10:00:00.000Z';
const endedAtIso = '2026-07-16T10:30:00.000Z';

const validCreatePayload = {
  roomId: 'room-abc-123',
  gameMode: validGameModeId,
  startedAt: startedAtIso,
  status: MatchStatus.CREATED,
  endedAt: endedAtIso,
};

describe('CreateMatchHistoryDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateMatchHistoryDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        roomId: 'room-abc-123',
        gameMode: validGameModeId,
        status: MatchStatus.CREATED,
        startedAt: expect.any(Date),
        endedAt: expect.any(Date),
      }),
    );
    expect(result.startedAt.toISOString()).toBe(startedAtIso);
    expect(result.endedAt!.toISOString()).toBe(endedAtIso);
  });

  it('accepts a valid payload without optional fields', async () => {
    const { status: _status, endedAt: _endedAt, ...requiredOnly } =
      validCreatePayload;

    const result = await transformDto(CreateMatchHistoryDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        roomId: 'room-abc-123',
        gameMode: validGameModeId,
        startedAt: expect.any(Date),
      }),
    );
    expect(result.status).toBeUndefined();
    expect(result.endedAt).toBeUndefined();
  });

  describe('required fields', () => {
    it.each(['roomId', 'gameMode', 'startedAt'] as const)(
      'rejects when %s is missing',
      async (field) => {
        const payload = { ...validCreatePayload };
        delete payload[field];

        await expect(
          transformDto(CreateMatchHistoryDto, payload),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when roomId is empty string', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          roomId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when gameMode is empty string', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          gameMode: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects non-string roomId', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          roomId: 123,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid MongoId gameMode', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          gameMode: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-date startedAt', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          startedAt: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects object startedAt', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          startedAt: { year: 2026 },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-date endedAt', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          endedAt: 'not-a-date',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid MatchStatus values', async () => {
      const created = await transformDto(CreateMatchHistoryDto, {
        ...validCreatePayload,
        status: MatchStatus.CREATED,
      });
      const completed = await transformDto(CreateMatchHistoryDto, {
        ...validCreatePayload,
        status: MatchStatus.COMPLETED,
      });

      expect(created.status).toBe(MatchStatus.CREATED);
      expect(completed.status).toBe(MatchStatus.COMPLETED);
    });

    it('rejects invalid status enum value', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          status: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects non-enum status string', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          status: 'NOT_A_STATUS',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateMatchHistoryDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateMatchHistoryDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateMatchHistoryDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateMatchHistoryDto, {
      roomId: 'room-updated',
    });

    expect(result).toEqual({ roomId: 'room-updated' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateMatchHistoryDto, {
      status: MatchStatus.COMPLETED,
      endedAt: endedAtIso,
    });

    expect(result).toEqual({
      status: MatchStatus.COMPLETED,
      endedAt: expect.any(Date),
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateMatchHistoryDto, { roomId: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateMatchHistoryDto, { roomId: 123 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateMatchHistoryDto, { status: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid MongoId on partial update', async () => {
    await expect(
      transformDto(UpdateMatchHistoryDto, { gameMode: 'bad-id' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateMatchHistoryDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
