import { ModuleRef } from '@nestjs/core';
import { PLATE_TIERS_DEFAULTS } from '../config/keys/plate-tiers.schema';
import type { EarnedEditionsConfig } from '../config/keys/earned-editions.schema';
import { AssetRarity, AssetType } from '../assetData/schemas/assetData.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { earnedCodes } from '../store/front/earned-editions';
import { PlayerInventoryService } from './player-inventory.service';

/**
 * BF10 (Kanak M21 #8): an item on the live-ops `earned_editions` roster
 * showed no Earned tag in the Garage, because the inventory read only passed
 * the static catalog flag on. The read now marks it from the roster too (one
 * source, like the plate tier); the Garage reads that flag.
 */

const USER_ID = '507f1f77bcf86cd799439011';
const ROSTER: EarnedEditionsConfig = {
  items: [{ item: 'TRL-005', price_rc: 7500 }],
};

describe('BF10 earned codes from the earned_editions roster', () => {
  it('lists the roster rows that are store items', () => {
    expect([...earnedCodes(ROSTER)]).toEqual(['TRL-005']);
    expect(earnedCodes({ items: [] }).size).toBe(0);
    // NFR-005 is not a store item: skipped, as the store overlay does
    expect([
      ...earnedCodes({
        items: [{ item: 'NFR-005', price_rc: 6000 }, ...ROSTER.items],
      }),
    ]).toEqual(['TRL-005']);
  });
});

describe('BF10 GET /inventory/user/items marks Earned Editions', () => {
  const docs = new Map<string, unknown>([
    [
      `${AssetType.DRIFT_TRAIL}:1005`,
      {
        assetType: AssetType.DRIFT_TRAIL,
        assetId: 1005,
        assetName: { en: 'Trail 5' },
        rarity: AssetRarity.EPIC,
        metaData: { itemCode: 'TRL-005', earnedEdition: false },
      },
    ],
    [
      `${AssetType.DRIFT_TRAIL}:1006`,
      {
        assetType: AssetType.DRIFT_TRAIL,
        assetId: 1006,
        assetName: { en: 'Trail 6' },
        rarity: AssetRarity.RARE,
        metaData: { itemCode: 'TRL-006', earnedEdition: false },
      },
    ],
    [
      `${AssetType.NAME_FRAME}:30`,
      {
        assetType: AssetType.NAME_FRAME,
        assetId: 30,
        assetName: { en: 'Frame 30' },
        rarity: AssetRarity.EPIC,
        // a catalog Earned Edition keeps its tag without a roster row
        metaData: { itemCode: 'NFR-030', earnedEdition: true },
      },
    ],
  ]);

  const build = (config: (key: string) => Promise<unknown>) => {
    const repo = {
      findByUserId: jest.fn().mockResolvedValue({
        userId: USER_ID,
        ownDriftTails: [
          { assetId: 1005, source: 'store' },
          { assetId: 1006, source: 'store' },
        ],
        ownNameFrames: [{ assetId: 30, source: 'store' }],
      }),
    };
    const redis = { get: jest.fn().mockResolvedValue(null), set: jest.fn() };
    const assetData = {
      fetchFullDocs: jest.fn().mockResolvedValue(docs),
    };
    const gameSetting = {
      getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
    };
    const moduleRef = { get: () => ({ get: config }) };
    const none = {} as never;
    return new PlayerInventoryService(
      repo as never,
      none,
      assetData as never,
      none,
      redis as never,
      gameSetting as never,
      none,
      none,
      none,
      none,
      none,
      moduleRef as unknown as ModuleRef,
    );
  };

  const flags = async (service: PlayerInventoryService) => {
    const { data } = await service.findOwnedItems(USER_ID);
    return Object.fromEntries(
      data.items.map((i) => [
        i.itemCode,
        { earned: i.earnedEdition, rarity: i.rarity },
      ]),
    );
  };

  it('a roster item carries earnedEdition: true and keeps its rarity (Categories #25)', async () => {
    const service = build(async (key) =>
      key === 'earned_editions' ? ROSTER : PLATE_TIERS_DEFAULTS,
    );
    expect(await flags(service)).toEqual({
      'TRL-005': { earned: true, rarity: AssetRarity.EPIC },
      'TRL-006': { earned: false, rarity: AssetRarity.RARE },
      'NFR-030': { earned: true, rarity: AssetRarity.EPIC },
    });
  });

  it('an empty roster or no config: only the catalog flag', async () => {
    const empty = build(async (key) =>
      key === 'earned_editions' ? { items: [] } : PLATE_TIERS_DEFAULTS,
    );
    const down = build(async () => {
      throw new Error('config down');
    });
    for (const service of [empty, down]) {
      const f = await flags(service);
      expect(f['TRL-005'].earned).toBe(false);
      expect(f['NFR-030'].earned).toBe(true);
    }
  });
});
