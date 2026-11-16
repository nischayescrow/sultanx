import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';
import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import {
  applyStarterLoadout,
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
    expect(STARTER_ITEM_CODES).toEqual(['CAR-001', 'CHR-001', 'NFR-S01', 'TTL-S01']);
    expect(STARTER_STICKER_CODES).toHaveLength(12);
    expect(STARTER_STICKER_CODES[0]).toBe('STK-S01');
    expect(STARTER_STICKER_CODES[11]).toBe('STK-S12');
    expect(STARTER_LOADOUT_CODES).toEqual(['CAR-001', 'CHR-001', 'NFR-S01', 'TTL-S01']);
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
});
