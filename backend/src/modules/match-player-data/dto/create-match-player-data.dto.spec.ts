import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';
import {
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './create-match-player-data.dto';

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
  matchId: new Types.ObjectId().toHexString(),
  roomType: RoomType.ONLINE_ROOM,
  isPrivateRoom: false,
  isMaster: true,
  carId: new Types.ObjectId().toHexString(),
  position: 1,
  stayTop2: true,
  photoSnaps: false,
  microChlWon: 2,
  finished: true,
  finishTimeSec: 95.5,
  dnfReason: DoNotFinishReason.NONE,
  xp: 100,
  coins: 50,
  driftScore: 1200,
  topSpeed: 180,
  nitroUsage: 3,
  crashes: 1,
};

describe('CreateMatchPlayerDataDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(
      CreateMatchPlayerDataDto,
      validCreatePayload,
    );

    expect(result).toEqual(
      expect.objectContaining({
        userId: validCreatePayload.userId,
        matchId: validCreatePayload.matchId,
        roomType: RoomType.ONLINE_ROOM,
        isPrivateRoom: false,
        isMaster: true,
        carId: validCreatePayload.carId,
        position: 1,
        stayTop2: true,
        photoSnaps: false,
        microChlWon: 2,
        finished: true,
        finishTimeSec: 95.5,
        dnfReason: DoNotFinishReason.NONE,
        xp: 100,
        coins: 50,
        driftScore: 1200,
        topSpeed: 180,
        nitroUsage: 3,
        crashes: 1,
      }),
    );
  });

  it('accepts a valid payload without optional fields', async () => {
    const {
      roomType: _rt,
      isPrivateRoom: _ipr,
      carId: _car,
      stayTop2: _st,
      photoSnaps: _ps,
      microChlWon: _mc,
      dnfReason: _dnf,
      ...requiredOnly
    } = validCreatePayload;

    const result = await transformDto(CreateMatchPlayerDataDto, requiredOnly);

    expect(result).toEqual(
      expect.objectContaining({
        userId: validCreatePayload.userId,
        matchId: validCreatePayload.matchId,
        isMaster: true,
        position: 1,
        finished: true,
        finishTimeSec: 95.5,
        xp: 100,
        coins: 50,
        driftScore: 1200,
        topSpeed: 180,
        nitroUsage: 3,
        crashes: 1,
      }),
    );
    expect(result.roomType).toBeUndefined();
    expect(result.carId).toBeUndefined();
  });

  describe('required fields', () => {
    it.each([
      'userId',
      'matchId',
      'isMaster',
      'position',
      'finished',
      'finishTimeSec',
      'xp',
      'coins',
      'driftScore',
      'topSpeed',
      'nitroUsage',
      'crashes',
    ] as const)('rejects when %s is missing', async (field) => {
      const payload = { ...validCreatePayload };
      delete payload[field];

      await expect(
        transformDto(CreateMatchPlayerDataDto, payload),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when userId is empty string', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          userId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects when matchId is empty string', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          matchId: '',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects invalid MongoId userId', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          userId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid MongoId matchId', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          matchId: 'not-a-mongo-id',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid MongoId carId', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          carId: 'bad-car',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'position',
      'finishTimeSec',
      'xp',
      'coins',
      'driftScore',
      'topSpeed',
      'nitroUsage',
      'crashes',
    ] as const)('rejects non-numeric %s', async (field) => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          [field]: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['isMaster', 'finished'] as const)(
      'rejects non-boolean %s',
      async (field) => {
        await expect(
          transformDto(CreateMatchPlayerDataDto, {
            ...validCreatePayload,
            [field]: 'yes',
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects negative xp', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          xp: -1,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid RoomType values', async () => {
      const online = await transformDto(CreateMatchPlayerDataDto, {
        ...validCreatePayload,
        roomType: RoomType.ONLINE_ROOM,
      });
      const training = await transformDto(CreateMatchPlayerDataDto, {
        ...validCreatePayload,
        roomType: RoomType.TRAINING,
      });

      expect(online.roomType).toBe(RoomType.ONLINE_ROOM);
      expect(training.roomType).toBe(RoomType.TRAINING);
    });

    it('rejects invalid roomType enum value', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          roomType: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts valid DoNotFinishReason values', async () => {
      const aborted = await transformDto(CreateMatchPlayerDataDto, {
        ...validCreatePayload,
        dnfReason: DoNotFinishReason.ABORTED,
      });

      expect(aborted.dnfReason).toBe(DoNotFinishReason.ABORTED);
    });

    it('rejects invalid dnfReason enum value', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          dnfReason: 99,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateMatchPlayerDataDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateMatchPlayerDataDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateMatchPlayerDataDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateMatchPlayerDataDto, {
      position: 3,
    });

    expect(result).toEqual({ position: 3 });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateMatchPlayerDataDto, {
      finished: false,
      xp: 200,
      dnfReason: DoNotFinishReason.DISCONNECTED,
    });

    expect(result).toEqual({
      finished: false,
      xp: 200,
      dnfReason: DoNotFinishReason.DISCONNECTED,
    });
  });

  it('still validates provided fields', async () => {
    await expect(
      transformDto(UpdateMatchPlayerDataDto, { userId: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects wrong type on partial update', async () => {
    await expect(
      transformDto(UpdateMatchPlayerDataDto, { coins: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enum on partial update', async () => {
    await expect(
      transformDto(UpdateMatchPlayerDataDto, { roomType: 99 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateMatchPlayerDataDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
