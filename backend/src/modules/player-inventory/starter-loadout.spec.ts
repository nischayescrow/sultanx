import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';
import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import {
  applyStarterLoadout,
  STARTER_ITEM_CODES,
  STARTER_LOADOUT_CODES,
  STARTER_STICKER_CODES,
} from './starter-loadout';

const row = (assetType: AssetType, assetId: number, itemCode: string) =>
  ({
    assetType,
    assetId,
    metaData: { itemCode, hidden: true },
  }) as unknown as MongoEntity<AssetData>;

describe('starter loadout (M06, Garage Starter Loadout)', () => {
  it('lists NFR-S01 + TTL-S01; the sticker set stays empty until SX-084', () => {
    expect(STARTER_ITEM_CODES).toEqual(['NFR-S01', 'TTL-S01']);
    expect(STARTER_STICKER_CODES).toEqual([]);
    expect(STARTER_LOADOUT_CODES).toEqual(['NFR-S01', 'TTL-S01']);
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
