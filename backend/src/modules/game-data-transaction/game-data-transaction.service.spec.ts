import { Types } from 'mongoose';
import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  CATALOG,
  CATALOG_BY_CODE,
  catalogItem,
  type CatalogItem,
} from '../catalog/catalog.data';
import { kitItemsOf, kitLoadoutOf } from '../car-config/utils/kit-loadout.util';
import { FIELD_BY_TYPE } from '../player-inventory/inventory.fields';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import type { GameDataTrxnCreatePayload } from './dto/game-data-transaction.dto';
import { GameDataTrxnService } from './game-data-transaction.service';
import { GameDataTrxnType } from './schemas/game-data-transaction.schema';

const USER = new Types.ObjectId().toHexString();
/** CAR-030 / 031 / 034 / 035 have no model yet (A24): MDL-001 stands in. */
const modelOf = (car: CatalogItem) =>
  CATALOG_BY_CODE.get(car.modelCode ?? 'MDL-001')!;
type Row = { assetId: number; source?: string };
type Doc = Record<string, Row[]>;

/** The real give path on one in-memory inventory. */
function setup(seed: Doc = {}) {
  const doc: Doc = structuredClone(seed);
  const configs: Record<string, unknown>[] = [];
  const audits = new Set<string>();
  const hooks: { beforePush?: (field: string) => void } = {};

  const invRepo = {
    pushOwnedIfAbsent: async (_u: string, field: string, asset: Row) => {
      hooks.beforePush?.(field);
      const list = (doc[field] ??= []);
      if (list.some((a) => a.assetId === asset.assetId)) return false;
      list.push(asset);
      return true;
    },
    claimTimedRow: async (
      _u: string,
      field: string,
      assetId: number,
      timed: string[],
      set: { source: string },
    ) => {
      const row = (doc[field] ?? []).find(
        (a) => a.assetId === assetId && timed.includes(a.source ?? ''),
      );
      if (row) Object.assign(row, set);
      return Boolean(row);
    },
  };
  const carConfigs = {
    create: jest.fn(async (c: Record<string, unknown>) => {
      configs.push(c);
    }),
    createKitConfigInSession: jest.fn(
      async (_u: string, carAssetId: number, skinAssetId: number, kit: object) => {
        if (configs.some((c) => c.skinAssetId === skinAssetId)) return false;
        configs.push({ carAssetId, skinAssetId, kit });
        return true;
      },
    ),
    refreshUserCache: jest.fn(async () => undefined),
  };
  const inventory = Object.assign(
    Object.create(PlayerInventoryService.prototype) as PlayerInventoryService,
    {
      playerInventoryRepo: invRepo,
      carConfigService: carConfigs,
      carService: { findAll: async () => ({ data: [] }) },
      findByUserIdMongoDoc: async () => structuredClone(doc),
      refreshCaches: jest.fn(async () => undefined),
      grantStickers: jest.fn(async () => undefined),
      // The write this replaced: whole owned lists.
      update: async (_id: string, patch: object) => Object.assign(doc, patch),
    },
  );
  const auditRepo = {
    createIfAbsent: async (p: { _id?: string }) =>
      audits.has(p._id!) ? null : (audits.add(p._id!), p),
    deleteByIds: async (ids: string[]) => ids.forEach((id) => audits.delete(id)),
  };
  const assetData = {
    getParentAssetId: async (_t: AssetType, id: number) => {
      const car = CATALOG.items.find(
        (i) => i.type === AssetType.CAR_SKIN && i.assetId === id,
      );
      return car ? (modelOf(car).assetId ?? undefined) : undefined;
    },
  };
  const users = { incrementWallet: jest.fn(async () => undefined) };
  const svc = new GameDataTrxnService(
    auditRepo as never,
    inventory,
    {} as never,
    carConfigs as never,
    {} as never,
    assetData as never,
    users as never,
  );
  return { svc, doc, configs, audits, hooks, carConfigs, inventory, users };
}

const pay = (
  item: Pick<CatalogItem, 'type' | 'assetId'>,
  extra: Partial<GameDataTrxnCreatePayload> = {},
): GameDataTrxnCreatePayload =>
  ({
    _id: new Types.ObjectId().toHexString(),
    userId: USER,
    source: GameDataSource.REWARD_SYSTEM,
    assetType: item.type,
    assetId: item.assetId,
    quantity: 1,
    transactionType: GameDataTrxnType.CREDIT,
    isConsumable: false,
    isTradable: false,
    grantSource: 'battle_pass',
    ...extra,
  }) as unknown as GameDataTrxnCreatePayload;

const ids = (rows?: Row[]) =>
  (rows ?? []).map((r) => r.assetId).sort((a, b) => a - b);

describe('BF71 · a car given as a reward arrives with its kit (Car Instance & Kit #5)', () => {
  it.each(['CAR-030', 'CAR-031'])(
    '%s (Battle Pass): car, model, every kit item, the kit installed',
    async (code) => {
      const car = catalogItem(code)!;
      const kit = kitItemsOf(car);
      expect(kit.length).toBeGreaterThan(0);
      const t = setup();
      await t.svc.grantInventoryCredits([pay(car)]);

      const model = modelOf(car);
      expect(t.doc.ownCarSkins).toEqual([
        expect.objectContaining({ assetId: car.assetId, source: 'battle_pass' }),
      ]);
      expect(ids(t.doc.ownCars)).toEqual([model.assetId]);
      for (const item of kit) {
        expect(t.doc[FIELD_BY_TYPE.get(item.type!)!.own]).toContainEqual(
          expect.objectContaining({ assetId: item.assetId, source: 'kit' }),
        );
      }
      expect(t.configs).toEqual([
        {
          carAssetId: model.assetId,
          skinAssetId: car.assetId,
          kit: kitLoadoutOf(car, []),
        },
      ]);
      expect(t.carConfigs.refreshUserCache).toHaveBeenCalledWith(USER);
      expect(t.inventory.refreshCaches).toHaveBeenCalledWith(USER);
    },
  );

  it('every themed car of the catalog with a kit gets all of it', async () => {
    const cars = CATALOG.items.filter(
      (i) =>
        i.type === AssetType.CAR_SKIN &&
        i.assetId !== null &&
        kitItemsOf(i).length > 0,
    );
    expect(cars.length).toBeGreaterThan(20);
    for (const car of cars) {
      const t = setup();
      await t.svc.grantInventoryCredits([pay(car)]);
      const given = kitItemsOf(car).filter((k) =>
        ids(t.doc[FIELD_BY_TYPE.get(k.type!)!.own]).includes(k.assetId!),
      );
      expect([car.code, given.length]).toEqual([car.code, kitItemsOf(car).length]);
    }
  });

  it('stopped halfway: the car is not owned yet, the next try completes it', async () => {
    const car = catalogItem('CAR-030')!;
    const t = setup();
    t.hooks.beforePush = (field) => {
      if (field === 'ownCars') throw new Error('mongo down');
    };
    const p = pay(car);
    await expect(t.svc.grantInventoryCredits([p])).rejects.toThrow('mongo down');
    expect(t.doc.ownCarSkins).toBeUndefined();

    t.hooks.beforePush = undefined;
    await t.svc.grantInventoryCredits([p]);
    expect(ids(t.doc.ownCarSkins)).toEqual([car.assetId]);
    expect(t.configs).toHaveLength(1);
  });

  it("a car held on a rental becomes the Captain's (Car Trial #9)", async () => {
    const car = catalogItem('CAR-030')!;
    const t = setup({ ownCarSkins: [{ assetId: car.assetId!, source: 'rental' }] });
    await t.svc.grantInventoryCredits([pay(car)]);
    expect(t.doc.ownCarSkins).toEqual([
      expect.objectContaining({ assetId: car.assetId, source: 'battle_pass' }),
    ]);
  });
});

describe('BF71 · giving a reward item never rewrites the owned list', () => {
  const title = { type: AssetType.PLAYER_TITLE, assetId: 7019 };

  it('a purchase made at the same moment stays', async () => {
    const t = setup({ ownTitles: [{ assetId: 1 }] });
    const read = t.inventory.findByUserIdMongoDoc.bind(t.inventory);
    t.inventory.findByUserIdMongoDoc = (async (id: string) => {
      const before = await read(id);
      t.doc.ownTitles.push({ assetId: 2, source: 'store' });
      return before;
    }) as never;
    await t.svc.grantInventoryCredits([pay(title)]);
    expect(ids(t.doc.ownTitles)).toEqual([1, 2, 7019]);
  });

  it('an audit row without its item (server stopped in between) is completed only by a repair', async () => {
    const t = setup();
    const p = pay(title);
    t.audits.add(p._id!);
    await t.svc.grantInventoryCredits([p]);
    expect(t.doc.ownTitles).toBeUndefined();
    await t.svc.grantInventoryCredits([p], { repair: true });
    await t.svc.grantInventoryCredits([p], { repair: true });
    expect(ids(t.doc.ownTitles)).toEqual([7019]);
  });

  it('a repair never gives XP or a consumable again', async () => {
    const t = setup();
    const xp = pay({ type: AssetType.XP, assetId: 1 });
    const card = pay(title, { isConsumable: true });
    t.audits.add(xp._id!).add(card._id!);
    await t.svc.grantInventoryCredits([xp, card], { repair: true });
    expect(t.users.incrementWallet).not.toHaveBeenCalled();
    expect(t.doc.ownTitles).toBeUndefined();
  });
});
