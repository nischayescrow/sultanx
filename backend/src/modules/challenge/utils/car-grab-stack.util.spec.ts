import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { DecalLocation } from '@/modules/car-config/schema/car-config.schema';
import {
  PromoComboChild,
  resolvePromoCarFromCombo,
} from './car-grab-stack.util';

function child(
  partial: Pick<PromoComboChild, 'assetType' | 'assetId'> &
    Partial<PromoComboChild>,
): PromoComboChild {
  return {
    name: '',
    rarity: '',
    ...partial,
  };
}

describe('resolvePromoCarFromCombo', () => {
  it('fills missing accessories with 0 and an empty decal list', () => {
    const item = resolvePromoCarFromCombo({
      children: [
        child({
          assetType: AssetType.CAR_SKIN,
          assetId: 44,
          name: 'Stallion Standard',
          rarity: 'common',
          parentAssetId: 12,
        }),
        child({
          assetType: AssetType.RIM,
          assetId: 7,
          name: 'Gold Rim',
          rarity: 'rare',
        }),
      ],
      carModel: {
        assetId: 12,
        name: 'Dune Beast',
        rarity: 'epic',
      },
      decalGeometry: [],
    });

    expect(item).toEqual({
      skinAssetId: 44,
      skinAssetName: 'Stallion Standard',
      skinAssetRarity: 'common',
      carAssetId: 12,
      carAssetName: 'Dune Beast',
      carAssetRarity: 'epic',
      eqpDecals: [],
      eqpRims: 7,
      eqpExhaustFx: 0,
      eqpUnderglow: 0,
      eqpPlateNumber: null,
      eqpDriftTail: 0,
      eqpEngineSound: 0,
      eqpHornSound: 0,
    });
  });

  it('keeps the first accessory when the combo repeats a slot', () => {
    const item = resolvePromoCarFromCombo({
      children: [
        child({ assetType: AssetType.RIM, assetId: 3 }),
        child({ assetType: AssetType.RIM, assetId: 9 }),
        child({ assetType: AssetType.NEON_UNDERGLOW, assetId: 5 }),
      ],
      carModel: null,
      decalGeometry: [],
    });

    expect(item.eqpRims).toBe(3);
    expect(item.eqpUnderglow).toBe(5);
    expect(item.skinAssetId).toBe(0);
    expect(item.skinAssetName).toBe('');
    expect(item.carAssetId).toBe(0);
  });

  it('places decals on the car default geometry in side order', () => {
    const item = resolvePromoCarFromCombo({
      children: [
        child({ assetType: AssetType.DECAL, assetId: 21 }),
        child({ assetType: AssetType.DECAL, assetId: 22 }),
      ],
      carModel: { assetId: 8, name: 'Sultan', rarity: 'rare' },
      decalGeometry: [
        { location: DecalLocation.FRONT, radius: 1.5, angle: 10 },
        { location: DecalLocation.REAR, radius: 2, angle: 0 },
      ],
    });

    expect(item.eqpDecals).toEqual([
      {
        decalAssetId: 21,
        location: DecalLocation.FRONT,
        radius: 1.5,
        angle: 10,
      },
      {
        decalAssetId: 22,
        location: DecalLocation.REAR,
        radius: 2,
        angle: 0,
      },
    ]);
  });
});
