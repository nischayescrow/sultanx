import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Language } from '@/types/common.type';
import { CreateGameSettingDto } from './create-game-setting.dto';
import { UpdateGameSettingDto } from './update-game-setting.dto';
import {
  AccelerationPaddle,
  GameControlType,
  GameFPS,
  GameQuality,
  ShadowResolution,
  SpeedUnit,
  SwitchStatus,
  TextureResolution,
  Transmission,
} from '../schemas/game-setting.schema';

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
  gameplay: {
    speedUnit: SpeedUnit.KMP,
    showMinimap: SwitchStatus.ON,
    language: Language.ENGLISH,
  },
  controls: {
    accelerationPaddle: AccelerationPaddle.PROGRRESSIVE,
    transmission: Transmission.AUTOMATIC,
    sensitivity: 75,
    charLookSensitivity: 75,
    charCameraSensitivity: 75,
    gameControlType: GameControlType.STEERING,
    driftTunning: {
      forwardGrip: 1,
      steeringGrip: 0.75,
      steeringAngle: 0.75,
      dynamicSteeringGrip: SwitchStatus.OFF,
    },
  },
  graphics: {
    graphicsQuality: GameQuality.HIGH,
    resolution: 50,
    gameFPS: GameFPS.HIGH,
    textureResolution: TextureResolution.HIGH,
    shadowResolution: ShadowResolution.HIGH,
    toneMap: SwitchStatus.OFF,
    lut: SwitchStatus.OFF,
    bloom: SwitchStatus.OFF,
    vignet: SwitchStatus.OFF,
    fps: SwitchStatus.OFF,
  },
  sound: {
    master: 50,
    music: 50,
    sfx: 50,
    engine: 50,
  },
};

describe('CreateGameSettingDto', () => {
  it('accepts a valid payload', async () => {
    const result = await transformDto(CreateGameSettingDto, validCreatePayload);

    expect(result).toEqual(
      expect.objectContaining({
        gameplay: expect.objectContaining({
          speedUnit: SpeedUnit.KMP,
          showMinimap: SwitchStatus.ON,
          language: Language.ENGLISH,
        }),
        controls: expect.objectContaining({
          accelerationPaddle: AccelerationPaddle.PROGRRESSIVE,
          transmission: Transmission.AUTOMATIC,
          sensitivity: 75,
          charLookSensitivity: 75,
          charCameraSensitivity: 75,
          gameControlType: GameControlType.STEERING,
          driftTunning: expect.objectContaining({
            forwardGrip: 1,
            steeringGrip: 0.75,
            steeringAngle: 0.75,
            dynamicSteeringGrip: SwitchStatus.OFF,
          }),
        }),
        graphics: expect.objectContaining({
          graphicsQuality: GameQuality.HIGH,
          resolution: 50,
          gameFPS: GameFPS.HIGH,
        }),
        sound: expect.objectContaining({
          master: 50,
          music: 50,
          sfx: 50,
          engine: 50,
        }),
      }),
    );
  });

  describe('required nested fields', () => {
    it.each([
      'speedUnit',
      'showMinimap',
      'language',
    ] as const)('rejects when gameplay.%s is missing', async (field) => {
      const gameplay = { ...validCreatePayload.gameplay };
      delete gameplay[field];

      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          gameplay,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'accelerationPaddle',
      'transmission',
      'sensitivity',
      'charLookSensitivity',
      'charCameraSensitivity',
      'gameControlType',
    ] as const)('rejects when controls.%s is missing', async (field) => {
      const controls = { ...validCreatePayload.controls };
      delete controls[field];

      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          controls,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'forwardGrip',
      'steeringGrip',
      'steeringAngle',
      'dynamicSteeringGrip',
    ] as const)('rejects when controls.driftTunning.%s is missing', async (field) => {
      const driftTunning = { ...validCreatePayload.controls.driftTunning };
      delete driftTunning[field];

      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          controls: {
            ...validCreatePayload.controls,
            driftTunning,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      'graphicsQuality',
      'resolution',
      'gameFPS',
      'textureResolution',
      'shadowResolution',
      'toneMap',
      'lut',
      'bloom',
      'vignet',
      'fps',
    ] as const)('rejects when graphics.%s is missing', async (field) => {
      const graphics = { ...validCreatePayload.graphics };
      delete graphics[field];

      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          graphics,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['master', 'music', 'sfx', 'engine'] as const)(
      'rejects when sound.%s is missing',
      async (field) => {
        const sound = { ...validCreatePayload.sound };
        delete sound[field];

        await expect(
          transformDto(CreateGameSettingDto, {
            ...validCreatePayload,
            sound,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('rejects when language is empty string', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          gameplay: {
            ...validCreatePayload.gameplay,
            language: '',
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('wrong types', () => {
    it('rejects string where number is expected (sound.master)', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          sound: {
            ...validCreatePayload.sound,
            master: 'loud',
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects boolean where number is expected (controls.sensitivity)', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          controls: {
            ...validCreatePayload.controls,
            sensitivity: true,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects number out of Min/Max range (sound.master)', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          sound: {
            ...validCreatePayload.sound,
            master: 150,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects number out of Min/Max range (driftTunning.forwardGrip)', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          controls: {
            ...validCreatePayload.controls,
            driftTunning: {
              ...validCreatePayload.controls.driftTunning,
              forwardGrip: 1.5,
            },
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('enum', () => {
    it('accepts valid enum values', async () => {
      const result = await transformDto(CreateGameSettingDto, {
        ...validCreatePayload,
        gameplay: {
          speedUnit: SpeedUnit.MPH,
          showMinimap: SwitchStatus.OFF,
          language: Language.ARABIC,
        },
        controls: {
          ...validCreatePayload.controls,
          transmission: Transmission.MANUAL,
          gameControlType: GameControlType.TILT_TO_STEER,
        },
        graphics: {
          ...validCreatePayload.graphics,
          graphicsQuality: GameQuality.ULTRA,
          gameFPS: GameFPS.LOW,
        },
      });

      expect(result.gameplay.speedUnit).toBe(SpeedUnit.MPH);
      expect(result.gameplay.language).toBe(Language.ARABIC);
      expect(result.controls.transmission).toBe(Transmission.MANUAL);
      expect(result.graphics.graphicsQuality).toBe(GameQuality.ULTRA);
    });

    it('rejects invalid SpeedUnit', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          gameplay: {
            ...validCreatePayload.gameplay,
            speedUnit: 99,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid Language string', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          gameplay: {
            ...validCreatePayload.gameplay,
            language: 'fr',
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid GameQuality', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          graphics: {
            ...validCreatePayload.graphics,
            graphicsQuality: 99,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('unknown properties', () => {
    it('rejects extra top-level properties', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          unknownField: 'nope',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects extra nested properties', async () => {
      await expect(
        transformDto(CreateGameSettingDto, {
          ...validCreatePayload,
          sound: {
            ...validCreatePayload.sound,
            extraVolume: 10,
          },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('UpdateGameSettingDto', () => {
  it('accepts an empty partial update', async () => {
    const result = await transformDto(UpdateGameSettingDto, {});

    expect(result).toEqual({});
  });

  it('accepts a single nested-field partial update', async () => {
    const result = await transformDto(UpdateGameSettingDto, {
      sound: { master: 80 },
    });

    expect(result).toEqual({
      sound: { master: 80 },
    });
  });

  it('accepts multiple nested partial fields', async () => {
    const result = await transformDto(UpdateGameSettingDto, {
      gameplay: {
        language: Language.ARABIC,
        speedUnit: SpeedUnit.MPH,
      },
      sound: {
        music: 40,
        sfx: 60,
      },
    });

    expect(result).toEqual({
      gameplay: {
        language: Language.ARABIC,
        speedUnit: SpeedUnit.MPH,
      },
      sound: {
        music: 40,
        sfx: 60,
      },
    });
  });

  it('still validates provided fields (wrong type)', async () => {
    await expect(
      transformDto(UpdateGameSettingDto, {
        sound: { master: 'loud' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates provided fields (invalid enum)', async () => {
    await expect(
      transformDto(UpdateGameSettingDto, {
        gameplay: { speedUnit: 99 },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still validates Min/Max when fields are present', async () => {
    await expect(
      transformDto(UpdateGameSettingDto, {
        controls: { sensitivity: 150 },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown properties on partial update', async () => {
    await expect(
      transformDto(UpdateGameSettingDto, { extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
