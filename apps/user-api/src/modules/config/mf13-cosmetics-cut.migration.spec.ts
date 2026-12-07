import {
  LEVEL_REWARDS_DEFAULTS,
  upgradeStoredLevelRewards,
} from './keys/level-rewards.schema';
import {
  STARTER_EQUIPPED_STICKERS,
  STARTER_STICKER_CODES,
} from '@/modules/player-inventory/starter-loadout';

type Migration = {
  upgradeLevelRewards(payload: unknown): unknown;
  STARTER_STICKERS: string[];
  STARTER_EQUIPPED: string[];
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261116090000-mf13CosmeticsCut.js') as Migration;
const m08 = require('../../../migrations/20261024070203-m08PlayerLevelCap.js') as {
  LEVEL_REWARDS_V1: { levels: Record<string, unknown>[] };
};
/* eslint-enable @typescript-eslint/no-require-imports */

describe('migration mf13CosmeticsCut (GDD 2026-11-16)', () => {
  it('turns the stored v1 table into the current GDD default (same as the API read upgrade)', () => {
    expect(migration.upgradeLevelRewards(m08.LEVEL_REWARDS_V1)).toEqual(LEVEL_REWARDS_DEFAULTS);
    expect(upgradeStoredLevelRewards(m08.LEVEL_REWARDS_V1)).toEqual(LEVEL_REWARDS_DEFAULTS);
  });

  it('keeps admin-set items on unchanged rows; nothing to do on a current payload', () => {
    const v1 = structuredClone(m08.LEVEL_REWARDS_V1);
    Object.assign(v1.levels[12], { item_id: 'NFR-021', placeholder: false });
    const up = migration.upgradeLevelRewards(v1) as typeof v1;
    expect(up.levels[12]).toMatchObject({ item_id: 'NFR-021', placeholder: false });
    expect(migration.upgradeLevelRewards(LEVEL_REWARDS_DEFAULTS)).toBeNull();
  });

  it('starter sticker constants match the API grant', () => {
    expect(migration.STARTER_STICKERS).toEqual(STARTER_STICKER_CODES);
    expect(migration.STARTER_EQUIPPED).toEqual(STARTER_EQUIPPED_STICKERS);
  });

  it('up: new active level_rewards version, old retired, sticker backfill; twice = no change; down restores', async () => {
    const config: Record<string, unknown>[] = [
      { _id: 'c1', key: 'level_rewards', version: 1, status: 'active', payload: structuredClone(m08.LEVEL_REWARDS_V1) },
    ];
    const inventoryUpdates: unknown[] = [];
    const match = (doc: Record<string, unknown>, q: Record<string, unknown>) =>
      Object.entries(q).every(([k, v]) => doc[k] === v);
    const db = {
      collection: (name: string) =>
        name === 'player-inventory'
          ? { updateMany: async (filter: unknown, update: unknown) => inventoryUpdates.push({ filter, update }) }
          : {
              findOne: async (q: Record<string, unknown>) => config.find((d) => match(d, q)) ?? null,
              find: (q: Record<string, unknown>) => ({
                sort: () => ({
                  limit: () => ({
                    toArray: async () =>
                      config.filter((d) => match(d, q)).sort((a, b) => Number(b.version) - Number(a.version)),
                  }),
                }),
              }),
              insertOne: async (doc: Record<string, unknown>) => config.push({ _id: `c${config.length + 1}`, ...doc }),
              updateOne: async (q: Record<string, unknown>, u: { $set: Record<string, unknown> }) => {
                const d = config.find((x) => match(x, q));
                if (d) Object.assign(d, u.$set);
              },
              deleteOne: async (q: Record<string, unknown>) => {
                const i = config.findIndex((x) => match(x, q));
                if (i >= 0) config.splice(i, 1);
              },
            },
    };
    await migration.up(db);
    await migration.up(db);
    expect(config.map((c) => [c.version, c.status])).toEqual([
      [1, 'retired'],
      [2, 'active'],
    ]);
    expect(config[1].payload).toEqual(LEVEL_REWARDS_DEFAULTS);
    expect(inventoryUpdates[0]).toEqual({
      filter: { $or: [{ stickerCodes: { $exists: false } }, { stickerCodes: { $size: 0 } }] },
      update: { $set: { stickerCodes: STARTER_STICKER_CODES, stickerSlots: STARTER_EQUIPPED_STICKERS } },
    });
    await migration.down(db);
    expect(config.map((c) => [c.version, c.status])).toEqual([[1, 'active']]);
  });
});
