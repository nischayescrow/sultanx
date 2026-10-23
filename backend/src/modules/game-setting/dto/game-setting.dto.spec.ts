import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { UpdateGameSettingDto } from './update-game-setting.dto';
import {
  GameControlType,
  SpeedUnit,
  SwitchStatus,
  Language,
} from '../schemas/game-setting.schema';

describe('GameSetting DTOs (unit)', () => {
  it('UpdateGameSettingDto accepts nested partial gameplay', async () => {
    const errors = await validateDto(UpdateGameSettingDto, {
      gameplay: {
        speedUnit: SpeedUnit.KMP,
        showMinimap: SwitchStatus.ON,
        language: Language.ENGLISH,
      },
      controls: {
        sensitivity: 50,
        charLookSensitivity: 40,
        charCameraSensitivity: 40,
      },
    });
    expect(errors).toHaveLength(0);
  });

  it('UpdateGameSettingDto rejects out-of-range sensitivity', async () => {
    const errors = await validateDto(UpdateGameSettingDto, {
      controls: { sensitivity: 150 },
    });
    expect(errors.length).toBeGreaterThan(0);
  });

  it('UpdateGameSettingDto rejects invalid language enum', async () => {
    const errors = await validateDto(UpdateGameSettingDto, {
      gameplay: { language: 'xx' },
    });
    expect(errors.length).toBeGreaterThan(0);
  });

  it('UpdateGameSettingDto accepts the two GDD schemes (Settings R2)', async () => {
    for (const scheme of [
      GameControlType.TAP_BUTTONS,
      GameControlType.STEERING_WHEEL,
    ]) {
      const errors = await validateDto(UpdateGameSettingDto, {
        controls: { gameControlType: scheme },
      });
      expect(errors).toHaveLength(0);
    }
    expect(GameControlType).toEqual({
      TAP_BUTTONS: 0,
      STEERING_WHEEL: 1,
      0: 'TAP_BUTTONS',
      1: 'STEERING_WHEEL',
    });
  });

  it('UpdateGameSettingDto rejects tilt (2), which is not a GDD scheme', async () => {
    const errors = await validateDto(UpdateGameSettingDto, {
      controls: { gameControlType: 2 },
    });
    expect(hasErrorOn(errors, 'controls')).toBe(true);
  });
});
