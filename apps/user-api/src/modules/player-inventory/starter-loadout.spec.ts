import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';
import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';

type Bf9Migration = { KEEP: Set<string> };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const bf9 = require('../../../migrations/20261123100000-bf9DefaultSetCleanup.js') as Bf9Migration;
import {
  applyStarterKit,
  applyStarterLoadout,
  STARTER_CARS,
  starterCarModelId,
  starterOwnedKeys,
  STARTER_ITEM_CODES,
  STARTER_LOADOUT_CODES,
  STARTER_STICKER_CODES,
  STICKER_SLOTS,
  starterStickerFields,
  defaultPlateAsset,
  markDefaultSources,
  stampAcquired,
  starterStickerGrants,
} from './starter-loadout';

const row = (assetType: AssetType, assetId: number, itemCode: string) =>
  ({
    assetType,
    assetId,
    metaData: { itemCode, hidden: true },
  }) as unknown as MongoEntity<AssetData>;

describe('starter loadout (M06, Garage Starter Loadout)', () => {
  it('lists the catalog starter items (M15); Starter Stickers STK-S01…S12, S01–S05 equipped (MF13)', () => {
    // BF35: + PHO-S01 Default Photo, PFR-S01 Default Frame (catalog order)
    expect(STARTER_ITEM_CODES).toEqual(['CAR-001', 'CHR-001', 'NFR-S01', 'PFR-S01', 'PHO-S01', 'TTL-S01']);
    expect(STARTER_STICKER_CODES).toHaveLength(12);
    expect(STARTER_STICKER_CODES[0]).toBe('STK-S01');
    expect(STARTER_STICKER_CODES[11]).toBe('STK-S12');
    expect(STARTER_LOADOUT_CODES).toEqual(['CAR-001', 'CHR-001', 'NFR-S01', 'PFR-S01', 'PHO-S01', 'TTL-S01']);
    expect(STICKER_SLOTS).toBe(5);
    expect(starterStickerFields()).toEqual({
      stickerCodes: STARTER_STICKER_CODES,
      stickerSlots: ['STK-S01', 'STK-S02', 'STK-S03', 'STK-S04', 'STK-S05'],
    });
    // Fresh arrays each call (no shared mutable default).
    expect(starterStickerFields().stickerCodes).not.toBe(starterStickerFields().stickerCodes);
  });

  it('adds and equips the starter rows', () => {
    const payload: UpdatePlayerInventoryDto = {
      ownNameFrames: [{ assetId: 0, isNew: false }],
      eqpNameFrame: 0,
      ownTitles: [],
    } as UpdatePlayerInventoryDto;

    const applied = applyStarterLoadout(payload, [
      row(AssetType.NAME_FRAME, 10, 'NFR-S01'),
      row(AssetType.PLAYER_TITLE, 46, 'TTL-S01'),
    ]);

    expect(applied).toEqual(['NFR-S01', 'TTL-S01']);
    expect(payload.ownNameFrames).toEqual([
      { assetId: 0, isNew: false },
      { assetId: 10, isNew: false, source: 'starter' },
    ]);
    expect(payload.eqpNameFrame).toBe(10);
    expect(payload.ownTitles).toEqual([
      { assetId: 46, isNew: false, source: 'starter' },
    ]);
    expect(payload.eqpTitle).toBe(46);
  });

  it('BF35: owns and equips the starter photo PHO-S01 and frame PFR-S01 (Starter Loadout: never empty)', () => {
    const payload = {} as UpdatePlayerInventoryDto;
    const applied = applyStarterLoadout(payload, [
      row(AssetType.PHOTO, 901, 'PHO-S01'),
      row(AssetType.PHOTO_FRAME, 901, 'PFR-S01'),
    ]);
    expect(applied).toEqual(['PHO-S01', 'PFR-S01']);
    expect(payload.ownAvatars).toEqual([
      { assetId: 901, isNew: false, source: 'starter' },
    ]);
    expect(payload.eqpAvatar).toBe(901);
    expect(payload.ownAvatarFrames).toEqual([
      { assetId: 901, isNew: false, source: 'starter' },
    ]);
    expect(payload.eqpAvatarFrame).toBe(901);
    expect(starterOwnedKeys().has('photo:901')).toBe(true);
    expect(starterOwnedKeys().has('photo_frame:901')).toBe(true);
  });

  it('owns the starter car with its model, drives it when none is set, and adds the default plate 4235 (M15)', () => {
    const payload = {} as UpdatePlayerInventoryDto;
    const car = {
      ...row(AssetType.CAR_SKIN, 0, 'CAR-001'),
      metaData: { itemCode: 'CAR-001', parentAssetId: 0 },
    } as unknown as MongoEntity<AssetData>;

    expect(applyStarterLoadout(payload, [car])).toEqual(['CAR-001']);
    expect(payload.ownCarSkins).toEqual([
      { assetId: 0, isNew: false, source: 'starter' },
    ]);
    expect(payload.ownCars).toEqual([
      { assetId: 0, isNew: false, source: 'starter' },
    ]);
    expect(payload.eqpGlobalSkin).toBe(0);
    expect(payload.eqpCar).toBe(0);
    expect(payload.ownPlateNumbers).toEqual([defaultPlateAsset()]);

    // Twice = no duplicates; a driven car is kept.
    payload.eqpGlobalSkin = 3;
    applyStarterLoadout(payload, [car]);
    expect(payload.ownCarSkins).toHaveLength(1);
    expect(payload.ownPlateNumbers).toHaveLength(1);
    expect(payload.eqpGlobalSkin).toBe(3);
  });

  it('stamps source + date: defaults keep "default", nothing is overwritten', () => {
    const at = new Date('2026-11-16T00:00:00Z');
    const payload = {
      ownRims: [{ assetId: 1, isNew: false }],
      ownTitles: [{ assetId: 46, isNew: false, source: 'starter' }],
    } as unknown as UpdatePlayerInventoryDto;
    markDefaultSources(payload);
    const stamped = stampAcquired(payload as Record<string, unknown>, at) as UpdatePlayerInventoryDto;
    expect(stamped.ownRims).toEqual([{ assetId: 1, isNew: false, source: 'default', acquiredAt: at }]);
    expect(stamped.ownTitles).toEqual([{ assetId: 46, isNew: false, source: 'starter', acquiredAt: at }]);
    expect(starterStickerGrants(at)[0]).toEqual({ code: 'STK-S01', source: 'starter', acquiredAt: at });
  });

  it('does not duplicate an already-owned starter row', () => {
    const payload = {
      ownTitles: [{ assetId: 46, isNew: false }],
    } as UpdatePlayerInventoryDto;

    applyStarterLoadout(payload, [row(AssetType.PLAYER_TITLE, 46, 'TTL-S01')]);

    // Owned once; the row is marked as the starter grant.
    expect(payload.ownTitles).toEqual([
      { assetId: 46, isNew: false, source: 'starter' },
    ]);
  });

  it('skips per-car and slot categories', () => {
    const payload = {} as UpdatePlayerInventoryDto;

    const applied = applyStarterLoadout(payload, [
      row(AssetType.RIM, 3, 'RIM-X'),
      row(AssetType.EMOTE, 3, 'EMO-X'),
      row(AssetType.CURRENCY, 0, 'CUR-X'),
    ]);

    expect(applied).toEqual([]);
    // Only the shared default plate is added.
    expect(payload).toEqual({ ownPlateNumbers: [defaultPlateAsset()] });
  });

  describe('BF9 §39 default set = starter list', () => {
    it('the starter car is CAR-001 on model MDL-001 (asset 0)', () => {
      expect(STARTER_CARS.map((c) => c.code)).toEqual(['CAR-001']);
      expect(starterCarModelId(STARTER_CARS[0])).toBe(0);
    });

    it('adds the CAR-001 Common kit (K1 / K2, source kit) only when CAR-001 is owned', () => {
      const none = {} as UpdatePlayerInventoryDto;
      expect(applyStarterKit(none)).toEqual([]);
      expect(none).toEqual({});

      const payload = {
        ownCarSkins: [{ assetId: 0, isNew: false }],
        ownRims: [{ assetId: 3, isNew: false, source: 'store' }],
      } as unknown as UpdatePlayerInventoryDto;
      expect(applyStarterKit(payload)).toEqual(['CAR-001-K1', 'CAR-001-K2']);
      expect(payload.ownRims).toEqual([
        { assetId: 3, isNew: false, source: 'store' },
        { assetId: 5011, isNew: false, source: 'kit' },
      ]);
      expect(payload.ownUnderglows).toEqual([{ assetId: 5012, isNew: false, source: 'kit' }]);
      // Twice = no duplicates; markDefaultSources keeps `kit`.
      expect(applyStarterKit(payload)).toEqual([]);
      markDefaultSources(payload);
      expect(payload.ownUnderglows).toEqual([{ assetId: 5012, isNew: false, source: 'kit' }]);
    });

    it('never owns a paid asset-0 accessory (rim 0, UGL-001, exhaust 0 …)', () => {
      const keys = starterOwnedKeys();
      for (const paid of ['rim:0', 'neon_underglow:0', 'exhaust_fx:0', 'engine_sound:0', 'horn_sound:0', 'decal:0']) {
        expect(keys.has(paid)).toBe(false);
      }
    });

    it('the cleanup migration keeps exactly what a new account owned then; BF35 added PHO-S01 / PFR-S01 later', () => {
      // BF9 ran before GDD 2026-12-02; the BF35 migration grants the two new starter items
      const bf35 = ['photo:901', 'photo_frame:901'];
      const now = [...starterOwnedKeys()];
      expect(now).toEqual(expect.arrayContaining(bf35));
      expect([...bf9.KEEP].sort()).toEqual(now.filter((k) => !bf35.includes(k)).sort());
    });
  });
});
