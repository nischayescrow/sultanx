import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
  UpdateUserCarConfigDto,
} from './create-car-config.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CAR_SLOT_NAMES } from '@/modules/player-inventory/inventory.fields';

const numberSlots = CAR_SLOT_NAMES.filter((slot) => slot !== 'eqpDecals');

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

describe('CreateCarConfigDto', () => {
  it('accepts a userId and car assetId', async () => {
    const errors = await validateDto(CreateCarConfigDto, {
      userId: '507f1f77bcf86cd799439011',
      assetId: 5,
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects a missing userId', async () => {
    const errors = await validateDto(CreateCarConfigDto, { assetId: 5 });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('rejects a userId that is not a mongo id', async () => {
    const errors = await validateDto(CreateCarConfigDto, {
      userId: 'nope',
      assetId: 5,
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('rejects a missing car assetId', async () => {
    const errors = await validateDto(CreateCarConfigDto, {
      userId: '507f1f77bcf86cd799439011',
    });
    expect(hasErrorOn(errors, 'assetId')).toBe(true);
  });
});

describe('UpdateUserCarConfigDto', () => {
  it('exposes every car-config slot from the field map', () => {
    expect([...numberSlots].sort()).toEqual(
      [
        'eqpCarSkins',
        'eqpDriftTail',
        'eqpEngineSound',
        'eqpExhaustFx',
        'eqpHornSound',
        'eqpPlateNumber',
        'eqpRims',
        'eqpUnderglow',
      ].sort(),
    );
  });

  it.each(numberSlots)('accepts %s as a number', async (slot) => {
    const errors = await validateStrict(UpdateUserCarConfigDto, { [slot]: 3 });
    expect(errors).toHaveLength(0);
  });

  it.each(numberSlots)('accepts %s cleared with 0', async (slot) => {
    const errors = await validateStrict(UpdateUserCarConfigDto, { [slot]: 0 });
    expect(errors).toHaveLength(0);
  });

  it.each(numberSlots)('rejects %s when it is a string', async (slot) => {
    const errors = await validateDto(UpdateUserCarConfigDto, { [slot]: '3' });
    expect(hasErrorOn(errors, slot)).toBe(true);
  });

  it.each(numberSlots)('rejects %s when it is negative', async (slot) => {
    const errors = await validateDto(UpdateUserCarConfigDto, { [slot]: -2 });
    expect(hasErrorOn(errors, slot)).toBe(true);
  });

  it('accepts a full loadout', async () => {
    const loadout: Record<string, unknown> = {
      eqpDecals: [
        {
          decalAssetId: 1,
          location: 2,
          radius: 0.5,
          angle: 15,
        },
        {
          decalAssetId: 2,
          location: 0,
          radius: 1,
          angle: 0,
        },
      ],
    };
    for (const slot of numberSlots) {
      loadout[slot] = 1;
    }

    const errors = await validateStrict(UpdateUserCarConfigDto, loadout);
    expect(errors).toHaveLength(0);
  });

  it('accepts an empty decal list', async () => {
    const errors = await validateStrict(UpdateUserCarConfigDto, {
      eqpDecals: [],
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects decals that are not placement objects', async () => {
    const errors = await validateDto(UpdateUserCarConfigDto, {
      eqpDecals: [1],
    });
    expect(hasErrorOn(errors, 'eqpDecals')).toBe(true);
  });

  it('rejects decals with an invalid location', async () => {
    const errors = await validateDto(UpdateUserCarConfigDto, {
      eqpDecals: [
        {
          decalAssetId: 1,
          location: 9,
          radius: 0.5,
          angle: 15,
        },
      ],
    });
    expect(hasErrorOn(errors, 'eqpDecals')).toBe(true);
  });

  it('rejects decals that are not a list', async () => {
    const errors = await validateDto(UpdateUserCarConfigDto, { eqpDecals: 1 });
    expect(hasErrorOn(errors, 'eqpDecals')).toBe(true);
  });

  it('rejects userId and assetId, which are not client editable', async () => {
    const errors = await validateStrict(UpdateUserCarConfigDto, {
      userId: '507f1f77bcf86cd799439011',
      assetId: 5,
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });
});

describe('UpdateCarConfigDto', () => {
  it('accepts a partial payload', async () => {
    const errors = await validateDto(UpdateCarConfigDto, { eqpRims: 2 });
    expect(errors).toHaveLength(0);
  });
});
