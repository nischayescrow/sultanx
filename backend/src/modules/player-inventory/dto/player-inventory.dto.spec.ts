import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  CreatePlayerInventoryDto,
  PlayerAssetDto,
} from './create-player-inventory.dto';
import {
  EquippedBadgeSlotsDto,
  EquippedEmoteSlotsDto,
  UpdatePlayerInvByUserDto,
} from './update-player-inv-by-user.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';

/** Mirrors the global pipe (whitelist + forbidNonWhitelisted) for key checks. */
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
  it('accepts an assetId with the isNew flag', async () => {
    const errors = await validateDto(PlayerAssetDto, {
      assetId: 3,
      isNew: true,
    });
    expect(errors).toHaveLength(0);
  });

  it('defaults are allowed: isNew is optional', async () => {
    const errors = await validateDto(PlayerAssetDto, { assetId: 0 });
    expect(errors).toHaveLength(0);
  });

  it('rejects a non-numeric assetId', async () => {
    const errors = await validateDto(PlayerAssetDto, { assetId: 'three' });
    expect(hasErrorOn(errors, 'assetId')).toBe(true);
  });

  it('rejects a negative assetId', async () => {
    const errors = await validateDto(PlayerAssetDto, { assetId: -1 });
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
  it('accepts a userId with owned and equipped garage categories', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      userId: '507f1f77bcf86cd799439011',
      ownCharacters: [{ assetId: 1, isNew: false }],
      eqpCharacter: { assetId: 1, isNew: false },
      ownPlayerEmotes: [{ assetId: 5, isNew: true }],
      eqpPlayerEmotes: { 1: { assetId: 5, isNew: true } },
      ownHornSounds: [{ assetId: 2, isNew: true }],
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects a missing userId', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      ownCharacters: [],
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('rejects a userId that is not a mongo id', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      userId: 'not-an-id',
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('rejects an owned entry without an assetId', async () => {
    const errors = await validateDto(CreatePlayerInventoryDto, {
      userId: '507f1f77bcf86cd799439011',
      ownRims: [{ isNew: true }],
    });
    expect(hasErrorOn(errors, 'ownRims')).toBe(true);
  });
});

describe('UpdatePlayerInvByUserDto', () => {
  const equipKeys = [
    'equipped_character',
    'equipped_avatar',
    'equipped_avatarFrame',
    'equipped_nameCard',
    'equipped_nameFrame',
    'equipped_title',
    'equipped_playerTitle',
    'equipped_victorySpray',
    'equipped_companion',
    'equipped_car',
  ];

  it.each(equipKeys)('accepts %s as an assetId', async (key) => {
    const errors = await validateStrict(UpdatePlayerInvByUserDto, { [key]: 4 });
    expect(errors).toHaveLength(0);
  });

  it.each(equipKeys)('rejects %s when it is not a number', async (key) => {
    const errors = await validateDto(UpdatePlayerInvByUserDto, { [key]: '4' });
    expect(hasErrorOn(errors, key)).toBe(true);
  });

  it('accepts an empty payload', async () => {
    const errors = await validateStrict(UpdatePlayerInvByUserDto, {});
    expect(errors).toHaveLength(0);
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
      const errors = await validateDto(EquippedBadgeSlotsDto, { 1: 'seven' });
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
      const errors = await validateDto(EquippedEmoteSlotsDto, {
        1: 1,
        2: 2,
        3: 3,
        4: 4,
        5: null,
      });
      expect(errors).toHaveLength(0);
    });
  });

  describe('markSeen', () => {
    it('accepts owned response keys mapped to assetIds', async () => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        markSeen: { owned_character: [1, 2], ownCarSkins: [9] },
      });
      expect(errors).toHaveLength(0);
    });

    it('accepts an empty map', async () => {
      const errors = await validateStrict(UpdatePlayerInvByUserDto, {
        markSeen: {},
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects an unknown owned key', async () => {
      const errors = await validateDto(UpdatePlayerInvByUserDto, {
        markSeen: { owned_auras: [1] },
      });
      expect(hasErrorOn(errors, 'markSeen')).toBe(true);
    });

    it('rejects non-numeric assetIds', async () => {
      const errors = await validateDto(UpdatePlayerInvByUserDto, {
        markSeen: { owned_character: ['1'] },
      });
      expect(hasErrorOn(errors, 'markSeen')).toBe(true);
    });

    it('rejects a non-array value', async () => {
      const errors = await validateDto(UpdatePlayerInvByUserDto, {
        markSeen: { owned_character: 1 },
      });
      expect(hasErrorOn(errors, 'markSeen')).toBe(true);
    });
  });
});
