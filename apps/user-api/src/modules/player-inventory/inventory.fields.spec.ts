import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  ALL_GARAGE_RES_KEYS,
  CAR_ACCESSORY_FIELDS,
  carSlotAssetIds,
  EQUIP_RES_KEYS,
  FIELD_BY_CAR_SLOT,
  FIELD_BY_EQP_RES_KEY,
  FIELD_BY_OWN_RES_KEY,
  FIELD_BY_TYPE,
  INVENTORY_FIELDS,
  OWN_RES_KEYS,
  parseGarageFieldQuery,
  pickGarageFields,
  UnknownGarageFieldError,
} from './inventory.fields';

describe('INVENTORY_FIELDS', () => {
  const unique = (values: string[]) => new Set(values).size === values.length;

  it('maps each asset type at most once', () => {
    expect(unique(INVENTORY_FIELDS.map((field) => field.type))).toBe(true);
    expect(FIELD_BY_TYPE.size).toBe(INVENTORY_FIELDS.length);
  });

  it('uses distinct inventory fields and response keys', () => {
    expect(unique(INVENTORY_FIELDS.map((field) => field.own))).toBe(true);
    expect(unique(OWN_RES_KEYS)).toBe(true);
    expect(unique(EQUIP_RES_KEYS)).toBe(true);
    expect(
      unique(
        INVENTORY_FIELDS.filter((field) => field.eqp).map(
          (field) => field.eqp as string,
        ),
      ),
    ).toBe(true);
  });

  it('gives every category an owned array and response key', () => {
    for (const field of INVENTORY_FIELDS) {
      expect(field.own.startsWith('own')).toBe(true);
      expect(field.resOwn.length).toBeGreaterThan(0);
    }
  });

  it('pairs an equipped response key with every equippable field', () => {
    for (const field of INVENTORY_FIELDS) {
      expect(Boolean(field.eqp)).toBe(Boolean(field.resEqp));
    }
  });

  it('equips most car accessories per car; skins also have a global garage slot', () => {
    for (const field of CAR_ACCESSORY_FIELDS) {
      expect(field.car).toBeDefined();

      if (field.type === AssetType.CAR_SKIN) {
        expect(field.eqp).toBe('eqpGlobalSkin');
        expect(field.resEqp).toBe('equipped_globalSkin');
      } else {
        expect(field.eqp).toBeUndefined();
      }
    }

    expect(FIELD_BY_CAR_SLOT.size).toBe(CAR_ACCESSORY_FIELDS.length);
  });

  it('maps player titles to ownTitles / eqpTitle', () => {
    expect(FIELD_BY_TYPE.get(AssetType.PLAYER_TITLE)?.own).toBe('ownTitles');
    expect(FIELD_BY_TYPE.get(AssetType.PLAYER_TITLE)?.eqp).toBe('eqpTitle');
  });

  it('gives emotes 5 slots', () => {
    expect(FIELD_BY_TYPE.get(AssetType.EMOTE)?.slots).toEqual([1, 2, 3, 4, 5]);
  });

  it('does not map removed badge asset type', () => {
    expect(Object.values(AssetType)).not.toContain('badge');
    expect(FIELD_BY_TYPE.has('badge' as AssetType)).toBe(false);
  });

  it('treats decals as the only multi-value car slot', () => {
    const multi = CAR_ACCESSORY_FIELDS.filter((field) => field.multi);
    expect(multi.map((field) => field.type)).toEqual([AssetType.DECAL]);
  });

  it('extracts decalAssetId values from multi-slot placements', () => {
    const field = FIELD_BY_TYPE.get(AssetType.DECAL)!;
    expect(
      carSlotAssetIds(field, [
        { decalAssetId: 10, location: 2, radius: 0.5, angle: 15 },
        { decalAssetId: 0, location: 0, radius: 1, angle: 0 },
        { decalAssetId: 20, location: 1, radius: 0.2, angle: 5 },
      ]),
    ).toEqual([10, 20]);
  });

  it('binds only car skins to a specific car', () => {
    const bound = INVENTORY_FIELDS.filter((field) => field.carBound);
    expect(bound.map((field) => field.type)).toEqual([AssetType.CAR_SKIN]);
  });

  it('does not map removed asset types', () => {
    expect(Object.values(AssetType)).not.toContain('decal_pack');
    expect(Object.values(AssetType)).not.toContain('title');
    expect(FIELD_BY_TYPE.has(AssetType.CURRENCY)).toBe(false);
    expect(FIELD_BY_TYPE.has(AssetType.XP)).toBe(false);
  });

  it('resolves fields by request key in both directions', () => {
    for (const field of INVENTORY_FIELDS) {
      expect(FIELD_BY_OWN_RES_KEY.get(field.resOwn)).toBe(field);

      if (field.resEqp) {
        expect(FIELD_BY_EQP_RES_KEY.get(field.resEqp)).toBe(field);
      }
    }
  });
});

describe('garage field query helpers', () => {
  it('lists every owned and equipped response key', () => {
    expect(ALL_GARAGE_RES_KEYS).toEqual([...OWN_RES_KEYS, ...EQUIP_RES_KEYS]);
  });

  it('parseGarageFieldQuery returns null when fields omitted or blank', () => {
    expect(parseGarageFieldQuery()).toBeNull();
    expect(parseGarageFieldQuery('')).toBeNull();
    expect(parseGarageFieldQuery('   ')).toBeNull();
  });

  it('parseGarageFieldQuery dedupes and trims tokens', () => {
    expect(
      parseGarageFieldQuery(' equipped_character , equipped_car ,equipped_character'),
    ).toEqual(new Set(['equipped_character', 'equipped_car']));
  });

  it('parseGarageFieldQuery rejects unknown keys', () => {
    expect(() => parseGarageFieldQuery('equipped_character,not_a_field')).toThrow(
      UnknownGarageFieldError,
    );
  });

  it('pickGarageFields returns only requested keys', () => {
    const full = {
      equipped_character: 1,
      equipped_car: 5,
      owned_character: [],
    };

    expect(
      pickGarageFields(full, new Set(['equipped_character', 'equipped_car'])),
    ).toEqual({
      equipped_character: 1,
      equipped_car: 5,
    });
  });
});
