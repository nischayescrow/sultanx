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
  loadCatalog(file?: string): { byCode: Map<string, string> };
  unchangedFilter(
    id: unknown,
    doc: Record<string, unknown>,
    fields: string[],
  ): Record<string, unknown>;
  applyInventory(
    invColl: unknown,
    backup: unknown,
    inv: Record<string, unknown>,
    ctx: unknown,
    stats: { conflicts: number },
  ): Promise<{ plan: Plan; inv: Record<string, unknown> } | null>;
  applyConfig(
    ccColl: unknown,
    invColl: unknown,
    backup: unknown,
    cfg: Record<string, unknown>,
    inv: Record<string, unknown>,
    removed: Set<string>,
    ctx: unknown,
    stats: { conflicts: number; ccDeleted: number; ccUpdated: number },
  ): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const m =
  require('../../../migrations/20261123100000-bf9DefaultSetCleanup.js') as Migration;

const USER = 'u1';
const now = new Date('2026-11-23T00:00:00Z');
const ctx = (bought: string[] = [], earned: string[] = []) => ({
  defaults: new Set([
    'rim:0',
    'neon_underglow:0',
    'car_skin:7',
    'car_model:3',
    'name_frame:1',
    'player_title:2',
  ]),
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
const r = (assetId: number, source?: string): Row => ({
  assetId,
  isNew: false,
  ...(source ? { source } : {}),
});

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
    const inv = {
      ...starterInv(),
      ownRims: [r(0)],
      ownUnderglows: [r(0, 'default')],
    };
    const p = m.planInventory(inv, ctx());

    expect([...p.removed].sort()).toEqual(['neon_underglow:0', 'rim:0']);
    expect(p.split).toMatchObject({
      starter: 5,
      default: 2,
      bought: 0,
      earned: 0,
    });
    expect(p.set!.ownRims).toEqual([
      { assetId: 5011, isNew: false, source: 'kit', acquiredAt: now },
    ]);
    expect(p.set!.ownUnderglows).toEqual([
      { assetId: 5012, isNew: false, source: 'kit', acquiredAt: now },
    ]);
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
    expect((p.set!.ownRims as Row[]).map((x) => x.assetId)).toEqual([
      0, 4, 5011,
    ]);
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
    expect(p.set!.ownNameFrames).toEqual([
      { assetId: 10, isNew: false, source: 'starter', acquiredAt: now },
    ]);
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
    const removed = new Set([
      'rim:0',
      'neon_underglow:0',
      'car_skin:7',
      'decal:1',
    ]);

    it('deletes the config of a removed car', () => {
      expect(
        m.planConfig({ carAssetId: 3, skinAssetId: 7 }, removed, false),
      ).toEqual({ action: 'delete' });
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

  describe('hardening (merge review 2026-11-23)', () => {
    it('stops when the catalog is missing or empty instead of using no evidence', () => {
      expect(() => m.loadCatalog('/no/such/catalog.items.json')).toThrow(
        /cannot read the catalog/,
      );
      expect(m.loadCatalog().byCode.size).toBeGreaterThan(0);
    });

    it('locks on the planned-from values; a missing field must stay missing', () => {
      expect(
        m.unchangedFilter(
          'id1',
          { ownRims: [r(0)], defaultConfig: { eqpRims: 7 } },
          ['ownRims', 'defaultConfig.eqpRims', 'ownTitles'],
        ),
      ).toEqual({
        _id: 'id1',
        ownRims: [r(0)],
        'defaultConfig.eqpRims': 7,
        ownTitles: { $exists: false },
      });
    });

    /** Minimal collection: the first `misses` guarded writes miss. */
    const fakeColl = (doc: Record<string, unknown> | null, misses = 0) => {
      const calls = { updates: [] as unknown[], deletes: [] as unknown[] };
      let left = misses;
      return {
        calls,
        updateOne: jest.fn((filter: unknown, update: unknown) => {
          calls.updates.push({ filter, update });
          if (left > 0) {
            left -= 1;
            return Promise.resolve({ matchedCount: 0, upsertedId: null });
          }
          return Promise.resolve({ matchedCount: 1, upsertedId: 'new' });
        }),
        findOne: jest.fn(() => Promise.resolve(doc)),
        deleteOne: jest.fn((filter: unknown) => {
          calls.deletes.push(filter);
          return Promise.resolve({ deletedCount: 1 });
        }),
        countDocuments: jest.fn(() => Promise.resolve(0)),
      };
    };

    it('a purchase during the run makes the write miss; it re-reads, re-plans and keeps the purchase', async () => {
      const first = { _id: 'inv1', ...starterInv(), ownRims: [r(0)] };
      // The player bought rim 4 between our read and our write.
      const fresh = { ...first, ownRims: [r(0), r(4, 'store')] };
      const inv = fakeColl(fresh, 1);
      const backup = fakeColl(null);
      const stats = { conflicts: 0 };

      const res = await m.applyInventory(inv, backup, first, ctx(), stats);

      expect(stats.conflicts).toBe(1);
      expect(inv.findOne).toHaveBeenCalledTimes(1);
      // The backup written by the missed attempt is taken back, then rewritten.
      expect(backup.deleteOne).toHaveBeenCalledWith({ _id: 'inv:inv1' });
      const last = inv.calls.updates.at(-1) as {
        update: { $set: { ownRims: Row[] } };
      };
      expect(last.update.$set.ownRims.map((x) => x.assetId)).toEqual([4, 5011]);
      expect((res!.inv.ownRims as Row[]).map((x) => x.assetId)).toEqual([
        4, 5011,
      ]);
    });

    it('gives up after repeated changes instead of writing a stale plan', async () => {
      const first = { _id: 'inv1', ...starterInv(), ownRims: [r(0)] };
      const inv = fakeColl(first, 99);
      await expect(
        m.applyInventory(inv, fakeColl(null), first, ctx(), { conflicts: 0 }),
      ).rejects.toThrow(/kept changing/);
    });

    it('skips deleting a car row when the player owns that car again by now', async () => {
      const cfg = { _id: 'cc1', userId: USER, carAssetId: 3, skinAssetId: 7 };
      const cc = fakeColl(cfg);
      const inv = fakeColl(null);
      inv.countDocuments.mockResolvedValue(1);
      const stats = { conflicts: 0, ccDeleted: 0, ccUpdated: 0 };

      await m.applyConfig(
        cc,
        inv,
        fakeColl(null),
        cfg,
        { _id: 'inv1', ownCarSkins: [] },
        new Set(['car_skin:7']),
        ctx(),
        stats,
      );

      expect(cc.deleteOne).not.toHaveBeenCalled();
      expect(stats.ccDeleted).toBe(0);
    });

    it('deletes a removed car row only by its exact planned-from document', async () => {
      const cfg = {
        _id: 'cc1',
        userId: USER,
        carAssetId: 3,
        skinAssetId: 7,
        eqpRims: null,
      };
      const cc = fakeColl(cfg);
      const stats = { conflicts: 0, ccDeleted: 0, ccUpdated: 0 };

      await m.applyConfig(
        cc,
        fakeColl(null),
        fakeColl(null),
        cfg,
        { _id: 'inv1', ownCarSkins: [] },
        new Set(['car_skin:7']),
        ctx(),
        stats,
      );

      expect(cc.calls.deletes).toEqual([cfg]);
      expect(stats.ccDeleted).toBe(1);
    });
  });
});
