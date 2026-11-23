type Row = { assetId: number; isNew?: boolean; source?: string };
type Plan = {
  split: Record<string, number>;
  removed: Set<string>;
  removedRows: { field: string; key: string }[];
  starterAdded: string[];
  kitAdded: string[];
  equip: Record<string, number>;
  set: Record<string, unknown> | null;
};
type Migration = {
  KEEP: Set<string>;
  planInventory(inv: Record<string, unknown>, ctx: unknown): Plan;
  planConfig(
    cfg: Record<string, unknown>,
    removed: Set<string>,
    ownsSkinAfter: boolean,
  ): { action: string; set?: Record<string, unknown> } | null;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const m = require('../../../migrations/20261123100000-bf9DefaultSetCleanup.js') as Migration;

const USER = 'u1';
const now = new Date('2026-11-23T00:00:00Z');
const ctx = (bought: string[] = [], earned: string[] = []) => ({
  defaults: new Set(['rim:0', 'neon_underglow:0', 'car_skin:7', 'car_model:3', 'name_frame:1', 'player_title:2']),
  skinParent: new Map([
    [0, 0],
    [7, 3],
    [9, 3],
  ]),
  evidence: {
    bought: new Map(bought.length ? [[USER, new Set(bought)]] : []),
    earned: new Map(earned.length ? [[USER, new Set(earned)]] : []),
  },
  now,
});
const r = (assetId: number, source?: string): Row => ({ assetId, isNew: false, ...(source ? { source } : {}) });

const starterInv = () => ({
  userId: USER,
  ownCharacters: [r(0, 'starter')],
  ownCarSkins: [r(0, 'starter')],
  ownCars: [r(0, 'starter')],
  ownNameFrames: [r(10, 'starter')],
  ownTitles: [r(46, 'starter')],
  ownRims: [] as Row[],
  ownUnderglows: [] as Row[],
  eqpCharacter: 0,
  eqpNameFrame: 10,
  eqpTitle: 46,
  eqpGlobalSkin: 0,
  eqpCar: 0,
});

describe('BF9 §39 default-set cleanup migration (plan)', () => {
  it('removes default-set rows, keeps the starter list, adds the CAR-001 kit', () => {
    const inv = { ...starterInv(), ownRims: [r(0)], ownUnderglows: [r(0, 'default')] };
    const p = m.planInventory(inv, ctx());

    expect([...p.removed].sort()).toEqual(['neon_underglow:0', 'rim:0']);
    expect(p.split).toMatchObject({ starter: 5, default: 2, bought: 0, earned: 0 });
    expect(p.set!.ownRims).toEqual([{ assetId: 5011, isNew: false, source: 'kit', acquiredAt: now }]);
    expect(p.set!.ownUnderglows).toEqual([{ assetId: 5012, isNew: false, source: 'kit', acquiredAt: now }]);
    expect(p.kitAdded).toEqual(['CAR-001-K1', 'CAR-001-K2']);
  });

  it('keeps bought (store order / source) and earned (reward grant / source) rows', () => {
    const inv = {
      ...starterInv(),
      ownRims: [r(0), r(4, 'store')],
      ownUnderglows: [r(0)],
      ownCarSkins: [r(0, 'starter'), r(7)],
      ownCars: [r(0, 'starter'), r(3)],
      ownTitles: [r(46, 'starter'), r(30, 'level_reward')],
    };
    const p = m.planInventory(inv, ctx(['rim:0'], ['car_skin:7']));

    expect(p.removed).toEqual(new Set(['neon_underglow:0']));
    expect((p.set!.ownRims as Row[]).map((x) => x.assetId)).toEqual([0, 4, 5011]);
    // Earned skin 7 keeps its model 3; the title from a reward stays.
    expect(p.set!.ownCarSkins).toBeUndefined();
    expect(p.set!.ownCars).toBeUndefined();
    expect(p.set!.ownTitles).toBeUndefined();
    expect(p.split.bought).toBeGreaterThanOrEqual(2);
    expect(p.split.earned).toBeGreaterThanOrEqual(2);
  });

  it('removes a default car with its model and drives CAR-001 again', () => {
    const inv = {
      ...starterInv(),
      ownCarSkins: [r(0, 'starter'), r(7)],
      ownCars: [r(0, 'starter'), r(3)],
      eqpGlobalSkin: 7,
      eqpCar: 3,
    };
    const p = m.planInventory(inv, ctx());

    expect(p.removed).toEqual(new Set(['car_skin:7', 'car_model:3']));
    expect(p.set!.eqpGlobalSkin).toBe(0);
    expect(p.set!.eqpCar).toBe(0);
  });

  it('grants missing NFR-S01 / TTL-S01 and moves equipped removed items to the starter ones', () => {
    const inv = {
      ...starterInv(),
      ownNameFrames: [r(1)],
      ownTitles: [r(2)],
      eqpNameFrame: 1,
      eqpTitle: 2,
    };
    const p = m.planInventory(inv, ctx());

    expect(p.starterAdded).toEqual(['NFR-S01', 'TTL-S01']);
    expect(p.set!.ownNameFrames).toEqual([{ assetId: 10, isNew: false, source: 'starter', acquiredAt: now }]);
    expect(p.set!.eqpNameFrame).toBe(10);
    expect(p.set!.eqpTitle).toBe(46);
  });

  it('a clean starter account with the kit already owned needs no change', () => {
    const inv = {
      ...starterInv(),
      ownRims: [r(5011, 'kit')],
      ownUnderglows: [r(5012, 'kit')],
    };
    expect(m.planInventory(inv, ctx()).set).toBeNull();
  });

  it('never touches rental / test-drive rows (G07 timed instances), even on default-set items', () => {
    const inv = {
      ...starterInv(),
      ownRims: [r(0, 'test_drive')],
      ownCarSkins: [r(0, 'starter'), r(7, 'rental')],
      ownCars: [r(0, 'starter'), r(3)],
    };
    const p = m.planInventory(inv, ctx());

    expect(p.removed.has('rim:0')).toBe(false);
    expect(p.removed.has('car_skin:7')).toBe(false);
    // The rented car keeps its model.
    expect(p.removed.has('car_model:3')).toBe(false);
    expect(p.split.timed).toBe(2);
    expect(p.removedRows).toEqual([]);
  });

  describe('planConfig', () => {
    const removed = new Set(['rim:0', 'neon_underglow:0', 'car_skin:7', 'decal:1']);

    it('deletes the config of a removed car', () => {
      expect(m.planConfig({ carAssetId: 3, skinAssetId: 7 }, removed, false)).toEqual({ action: 'delete' });
    });

    it('sets removed slots back to stock (null) and drops removed decals on a kept car', () => {
      const c = m.planConfig(
        {
          carAssetId: 3,
          skinAssetId: 9,
          eqpRims: 0,
          eqpUnderglow: 4,
          eqpDecals: [{ decalAssetId: 1 }, { decalAssetId: 2 }],
          defaultConfig: { eqpRims: 0, eqpDecals: [] },
        },
        removed,
        true,
      );
      expect(c).toEqual({
        action: 'update',
        set: {
          eqpRims: null,
          eqpDecals: [{ decalAssetId: 2 }],
          'defaultConfig.eqpRims': null,
          slotEmptyNull: true,
        },
        slots: expect.any(Object),
      });
    });

    it('a removed part falls back to the car factory kit item when that is kept; plate → 4235', () => {
      const c = m.planConfig(
        {
          carAssetId: 3,
          skinAssetId: 9,
          eqpRims: 0,
          eqpPlateNumber: 2,
          defaultConfig: { eqpRims: 6, eqpPlateNumber: 2 },
          slotEmptyNull: true,
        },
        new Set(['rim:0', 'number_plate_number:2']),
        true,
      );
      expect(c!.set).toEqual({
        eqpRims: 6,
        eqpPlateNumber: 4235,
        'defaultConfig.eqpPlateNumber': 4235,
      });
    });

    it('CAR-001 gets K1 / K2 as its factory kit and on empty slots', () => {
      const c = m.planConfig(
        {
          carAssetId: 0,
          skinAssetId: 0,
          eqpRims: 0,
          eqpUnderglow: null,
          defaultConfig: { eqpRims: 0, eqpUnderglow: null },
          slotEmptyNull: true,
        },
        removed,
        true,
      );
      expect(c!.set).toEqual({
        eqpRims: 5011,
        eqpUnderglow: 5012,
        'defaultConfig.eqpRims': 5011,
        'defaultConfig.eqpUnderglow': 5012,
      });
    });

    it('keeps a bought rim installed on CAR-001 (only empty slots get the kit)', () => {
      const c = m.planConfig(
        {
          carAssetId: 0,
          skinAssetId: 0,
          eqpRims: 4,
          eqpUnderglow: 5012,
          defaultConfig: { eqpRims: 5011, eqpUnderglow: 5012 },
          slotEmptyNull: true,
        },
        removed,
        true,
      );
      expect(c).toBeNull();
    });
  });
});
