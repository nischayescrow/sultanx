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
} from './starter-loadout';

const row = (assetType: AssetType, assetId: number, itemCode: string) =>
  ({
    assetType,
    assetId,
    metaData: { itemCode, hidden: true },
  }) as unknown as MongoEntity<AssetData>;

describe('starter loadout (M06, Garage Starter Loadout)', () => {
  it('lists NFR-S01 + TTL-S01 from the catalog; Starter Stickers STK-S01…S12, S01–S05 equipped (MF13)', () => {
    expect(STARTER_ITEM_CODES).toEqual(['NFR-S01', 'TTL-S01']);
    expect(STARTER_STICKER_CODES).toHaveLength(12);
    expect(STARTER_STICKER_CODES[0]).toBe('STK-S01');
    expect(STARTER_STICKER_CODES[11]).toBe('STK-S12');
    expect(STARTER_LOADOUT_CODES).toEqual(['NFR-S01', 'TTL-S01']);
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
      { assetId: 10, isNew: false },
    ]);
    expect(payload.eqpNameFrame).toBe(10);
    expect(payload.ownTitles).toEqual([{ assetId: 46, isNew: false }]);
    expect(payload.eqpTitle).toBe(46);
  });

  it('does not duplicate an already-owned starter row', () => {
    const payload = {
      ownTitles: [{ assetId: 46, isNew: false }],
    } as UpdatePlayerInventoryDto;

    applyStarterLoadout(payload, [row(AssetType.PLAYER_TITLE, 46, 'TTL-S01')]);

    expect(payload.ownTitles).toEqual([{ assetId: 46, isNew: false }]);
  });

  it('skips per-car and slot categories', () => {
    const payload = {} as UpdatePlayerInventoryDto;

    const applied = applyStarterLoadout(payload, [
      row(AssetType.RIM, 3, 'RIM-X'),
      row(AssetType.EMOTE, 3, 'EMO-X'),
      row(AssetType.CURRENCY, 0, 'CUR-X'),
    ]);

    expect(applied).toEqual([]);
    expect(payload).toEqual({});
  });
});
