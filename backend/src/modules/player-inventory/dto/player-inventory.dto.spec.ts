import {
  CreatePlayerInventoryDto,
  EquippedBadgesDto,
  EquippedPlayerEmotesDto,
  PlayerAssetDto,
} from './create-player-inventory.dto';
import { UpdatePlayerInvByUserDto } from './update-player-inv-by-user.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { EQUIP_RES_KEYS } from '../inventory.fields';

async function validateStrict<T extends object>(
  DtoClass: new () => T,
  plain: Record<string, unknown>,
) {
  const instance = plainToInstance(DtoClass, plain);

  return validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
}

describe('PlayerAssetDto', () => {
  it('accepts a bare assetId', async () => {
    const errors = await validateDto(PlayerAssetDto, { assetId: 4 });
    expect(errors).toHaveLength(0);
  });

  it('accepts an assetId with the isNew flag', async () => {
    const errors = await validateDto(PlayerAssetDto, {
      assetId: 4,
      isNew: true,
    });
    expect(errors).toHaveLength(0);
  });

  it('defaults are allowed: isNew is optional', async () => {
    const errors = await validateDto(PlayerAssetDto, { assetId: 0 });
    expect(errors).toHaveLength(0);
  });

  it('rejects a missing assetId', async () => {
    const errors = await validateDto(PlayerAssetDto, {});
    expect(hasErrorOn(errors, 'assetId')).toBe(true);
  });

  it('rejects a non-boolean isNew', async () => {
    const errors = await validateDto(PlayerAssetDto, {
      assetId: 1,
      isNew: 'yes',
    });
    expect(hasErrorOn(errors, 'isNew')).toBe(true);
  });
});

describe('CreatePlayerInventoryDto', () => {
  it('accepts userId plus schema equip and own fields', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      userId: '507f1f77bcf86cd799439011',
      eqpCharacter: 1,
      ownCharacters: [{ assetId: 1, isNew: false }],
      eqpBadges: { 1: 2, 2: null },
      ownPlayerEmotes: [{ assetId: 5, isNew: true }],
      eqpPlayerEmotes: { 1: 5 },
      ownHornSounds: [{ assetId: 2, isNew: true }],
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects a missing userId', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      ownCharacters: [{ assetId: 1 }],
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('rejects a non-mongo userId', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      userId: 'not-an-id',
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('rejects owned assets that lack assetId', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      userId: '507f1f77bcf86cd799439011',
      ownRims: [{ isNew: true }],
    });
    expect(hasErrorOn(errors, 'ownRims')).toBe(true);
  });
});

describe('UpdatePlayerInvByUserDto', () => {
  const singleSlotKeys = EQUIP_RES_KEYS.filter(
    (key) => key !== 'equipped_badges' && key !== 'equipped_playerEmotes',
  );

  it('exposes only garage equip keys', () => {
    expect(
      [...singleSlotKeys, 'equipped_badges', 'equipped_playerEmotes'].sort(),
    ).toEqual([...EQUIP_RES_KEYS].sort());
  });

  it.each(singleSlotKeys)('accepts %s as an assetId', async (key) => {
    const errors = await validateStrict(UpdatePlayerInvByUserDto, { [key]: 4 });
    expect(errors).toHaveLength(0);
  });

  it.each(singleSlotKeys)('rejects %s when it is not a number', async (key) => {
    const errors = await validateDto(UpdatePlayerInvByUserDto, { [key]: '4' });
    expect(hasErrorOn(errors, key)).toBe(true);
  });

  it('accepts an empty payload', async () => {
    const errors = await validateStrict(UpdatePlayerInvByUserDto, {});
    expect(errors).toHaveLength(0);
  });

  it('rejects schema equip keys (not garage response keys)', async () => {
    const errors = await validateStrict(UpdatePlayerInvByUserDto, {
      eqpCharacter: 1,
    });
    expect(hasErrorOn(errors, 'eqpCharacter')).toBe(true);
  });

  it('rejects unknown keys', async () => {
    const errors = await validateStrict(UpdatePlayerInvByUserDto, {
      equipped_aura: 1,
    });
    expect(hasErrorOn(errors, 'equipped_aura')).toBe(true);
  });

  describe('badge slots', () => {
    it.each([1, 2, 3])('accepts slot %s', async (slot) => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        equipped_badges: { [slot]: 7 },
      });
      expect(errors).toHaveLength(0);
    });

    it('accepts null to clear a slot', async () => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        equipped_badges: { 1: null },
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects slot 4', async () => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        equipped_badges: { 4: 7 },
      });
      expect(hasErrorOn(errors, 'equipped_badges')).toBe(true);
    });

    it('rejects a non-numeric slot value', async () => {
      const errors = await validateDto(EquippedBadgesDto, { 1: 'seven' });
      expect(hasErrorOn(errors, '1')).toBe(true);
    });
  });

  describe('emote slots', () => {
    it.each([1, 2, 3, 4, 5])('accepts slot %s', async (slot) => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        equipped_playerEmotes: { [slot]: 2 },
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects slot 6', async () => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        equipped_playerEmotes: { 6: 2 },
      });
      expect(hasErrorOn(errors, 'equipped_playerEmotes')).toBe(true);
    });

    it('accepts all five slots at once', async () => {
      const errors = await validateDto(EquippedPlayerEmotesDto, {
        1: 1,
        2: 2,
        3: 3,
        4: 4,
        5: null,
      });
      expect(errors).toHaveLength(0);
    });
  });
});
