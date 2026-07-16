import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateUserDto, UpdateUserDto } from './create-user.dto';
import {
  DevicePlatform,
  PlayerRankNo,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';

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
  fcmToken: 'fcm-token-abc',
  firstName: 'Ada',
  lastName: 'Lovelace',
  picture: 'https://example.com/avatar.png',
  avatarId: 3,
  liveStatus: UserLiveStatus.ONLINE,
  primaryPlatform: DevicePlatform.ANDROID,
  accStatus: UserAccStatus.ACTIVE,
  totalCoins: 100,
  totalTickets: 5,
  totalXp: 250,
  totalDriftScore: 90,
  rank: PlayerRankNo.SALIK,
  level: 2,
  levelTarget: 300,
  tutorialProgress: 1,
};

describe('CreateUserDto', () => {
  it('accepts a valid full payload', async () => {
    const result = await transformDto(CreateUserDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        firstName: 'Ada',
        lastName: 'Lovelace',
        avatarId: 3,
        liveStatus: UserLiveStatus.ONLINE,
        primaryPlatform: DevicePlatform.ANDROID,
        accStatus: UserAccStatus.ACTIVE,
        totalCoins: 100,
        rank: PlayerRankNo.SALIK,
        level: 2,
      }),
    );
  });

  it('accepts an empty payload (all fields optional)', async () => {
    const result = await transformDto(CreateUserDto, {});

    expect(result).toEqual({});
  });

  describe('wrong types', () => {
    it.each(['fcmToken', 'firstName', 'lastName', 'picture'] as const)(
      'rejects non-string %s',
      async (field) => {
        await expect(
          transformDto(CreateUserDto, {
            ...validCreatePayload,
            [field]: 123,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it.each([
      'avatarId',
      'totalCoins',
      'totalTickets',
      'totalXp',
      'totalDriftScore',
      'level',
      'levelTarget',
      'tutorialProgress',
    ] as const)('rejects non-numeric %s', async (field) => {
      await expect(
        transformDto(CreateUserDto, {
          ...validCreatePayload,
          [field]: 'many',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'avatarId',
      'totalCoins',
      'level',
    ] as const)('rejects boolean %s', async (field) => {
      await expect(
        transformDto(CreateUserDto, {
          ...validCreatePayload,
          [field]: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid UserLiveStatus values', async () => {
      const offline = await transformDto(CreateUserDto, {
        liveStatus: UserLiveStatus.OFFLINE,
      });
      const inGame = await transformDto(CreateUserDto, {
        liveStatus: UserLiveStatus.IN_GAME,
      });

      expect(offline.liveStatus).toBe(UserLiveStatus.OFFLINE);
      expect(inGame.liveStatus).toBe(UserLiveStatus.IN_GAME);
    });

    it('accepts valid UserAccStatus values', async () => {
      const blocked = await transformDto(CreateUserDto, {
        accStatus: UserAccStatus.BLOCKED,
      });
      const deleted = await transformDto(CreateUserDto, {
        accStatus: UserAccStatus.DELETED,
      });

      expect(blocked.accStatus).toBe(UserAccStatus.BLOCKED);
      expect(deleted.accStatus).toBe(UserAccStatus.DELETED);
    });

    it('accepts valid DevicePlatform values', async () => {
      const ios = await transformDto(CreateUserDto, {
        primaryPlatform: DevicePlatform.IOS,
      });

      expect(ios.primaryPlatform).toBe(DevicePlatform.IOS);
    });

    it('accepts valid PlayerRankNo values', async () => {
      const sultan = await transformDto(CreateUserDto, {
        rank: PlayerRankNo.SULTAN_X,
      });

      expect(sultan.rank).toBe(PlayerRankNo.SULTAN_X);
    });

    it('rejects invalid liveStatus enum value', async () => {
      await expect(
        transformDto(CreateUserDto, { liveStatus: 99 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid accStatus enum value', async () => {
      await expect(
        transformDto(CreateUserDto, { accStatus: 99 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid primaryPlatform enum value', async () => {
      await expect(
        transformDto(CreateUserDto, { primaryPlatform: 99 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid rank enum value', async () => {
      await expect(
        transformDto(CreateUserDto, { rank: 99 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('constraints', () => {
    it('rejects level above Max(50)', async () => {
      await expect(
        transformDto(CreateUserDto, { level: 51 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts level at Max(50)', async () => {
      const result = await transformDto(CreateUserDto, { level: 50 });

      expect(result.level).toBe(50);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra / unknown properties', async () => {
      await expect(
        transformDto(CreateUserDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateUserDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateUserDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single-field partial update', async () => {
    const result = await transformDto(UpdateUserDto, { firstName: 'Updated' });

    expect(result).toEqual({ firstName: 'Updated' });
  });

  it('accepts multiple partial fields', async () => {
    const result = await transformDto(UpdateUserDto, {
      totalCoins: 500,
      accStatus: UserAccStatus.BLOCKED,
      level: 10,
    });

    expect(result).toEqual({
      totalCoins: 500,
      accStatus: UserAccStatus.BLOCKED,
      level: 10,
    });
  });

  it('still validates provided fields (wrong type)', async () => {
    await expect(
      transformDto(UpdateUserDto, { totalCoins: 'many' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates provided fields (invalid enum)', async () => {
    await expect(
      transformDto(UpdateUserDto, { liveStatus: 99 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates level Max(50)', async () => {
    await expect(
      transformDto(UpdateUserDto, { level: 100 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateUserDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
