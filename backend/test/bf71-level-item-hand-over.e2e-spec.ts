/**
 * BF71 · Level Rewards #14 against the development Mongo: a level item that
 * ships later goes to the Captains who already reached the level.
 * - L1 (from sign-up) and L5 are recorded while their items are stand-ins;
 *   `GET /playerlevel/findall` shows them as not ready;
 * - ADM-49 gets real items (a Decal and a car with its kit): one run gives
 *   both with one Inbox message each (NT-042), lowest level first, no RC; the
 *   car comes with its model, its kit items and the kit installed;
 * - a second run changes nothing; a stop before the message is finished later;
 * - an older account without level rows gets them from the bf71 migration.
 *
 * The dev database is shared: the config is stubbed, and the hand-over and the
 * migration only see this suite's guests. They are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf71-level-item
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { AssetDataService } from '../src/modules/assetData/assetData.service';
import { kitItemsOf } from '../src/modules/car-config/utils/kit-loadout.util';
import {
  CATALOG,
  CATALOG_BY_CODE,
  type CatalogItem,
} from '../src/modules/catalog/catalog.data';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { ECONOMY_DEFAULTS } from '../src/modules/config/keys/economy.schema';
import { LEVEL_REWARDS_DEFAULTS } from '../src/modules/config/keys/level-rewards.schema';
import { InboxService } from '../src/modules/inbox/inbox.service';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import {
  HAND_OVER_RETRY_MS,
  LevelItemHandOverService,
} from '../src/modules/reward-grant/level-item-hand-over.service';
import { LevelRewardService } from '../src/modules/reward-grant/level-reward.service';
import { RewardGrantRepository } from '../src/modules/reward-grant/repositories/reward-grant.repository';

type Doc = Record<string, any>;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../migrations/20261217120000-bf71LevelItemHandOver.js') as {
    up(db: unknown, client: unknown, opts: Doc): Promise<void>;
    down(db: unknown): Promise<void>;
  };

describe('BF71 level item hand-over (e2e)', () => {
  let h: E2eHarness;
  let captain: GuestSession;
  let second: GuestSession;
  let older: GuestSession;
  let car: CatalogItem;
  let decal: CatalogItem;
  let handOver: LevelItemHandOverService;
  const table = structuredClone(LEVEL_REWARDS_DEFAULTS);

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const col = (name: string) => h.connection.collection(name);
  const grant = (s: GuestSession, level: number) =>
    col('reward_grants').findOne({
      grantKey: `level_up:${s.mongoId}:${level}`,
    }) as Promise<Doc | null>;
  const inventory = (s: GuestSession) =>
    col('player-inventory').findOne({ userId: oid(s) }) as Promise<Doc>;
  const rcRows = (s: GuestSession) =>
    col('wallet_transactions').countDocuments({
      userId: oid(s),
      currency: 'RC',
      referenceType: 'level_up',
    });
  const inbox = async (s: GuestSession) => {
    const res = await request(h.server)
      .get('/v1/notif/inbox')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    const body = res.body as Doc;
    const list = (body.messages ?? body.items ?? body.data?.items ?? body.data) as Doc[];
    return list.filter((m) => m.type === 'level_reward');
  };
  const levelTable = async () => {
    const res = await request(h.server)
      .get('/playerlevel/findall')
      .set(h.authHeader(captain.accessToken));
    expect(res.status).toBe(200);
    return res.body.data as { level: number; placeholder: boolean }[];
  };
  const setItem = (level: number, code: string) =>
    Object.assign(table.levels[level - 1], {
      item_id: code,
      placeholder: false,
    });
  const ids = (rows?: { assetId: number }[]) => (rows ?? []).map((r) => r.assetId);

  beforeAll(async () => {
    h = await createE2eHarness();
    // Before any stub: the job may only see this suite's guests.
    const mine = () => h.cleanup.getUserIds();
    const repo = h.app.get(RewardGrantRepository);
    for (const name of ['findWaitingLevels', 'findUnfinishedHandOvers'] as const) {
      const real = (repo[name] as (...a: unknown[]) => Promise<Doc[]>).bind(repo);
      jest
        .spyOn(repo, name)
        .mockImplementation((async (first: unknown) =>
          (await real(first, 5000)).filter((r) =>
            mine().includes(String(r.userId)),
          )) as never);
    }
    const config = h.app.get(RemoteConfigService);
    const get = config.get.bind(config) as (key: string) => Promise<unknown>;
    jest.spyOn(config, 'get').mockImplementation((async (key: string) =>
      key === 'economy'
        ? ECONOMY_DEFAULTS
        : key === 'level_rewards'
          ? table
          : get(key)) as typeof config.get);

    captain = await h.auth('bf71-captain');
    second = await h.auth('bf71-second');
    older = await h.auth('bf71-older');
    handOver = h.app.get(LevelItemHandOverService);

    // A car with its kit and a Decal this database has, not in the starter set.
    const pool = CATALOG.items.filter(
      (i) =>
        i.source !== 'starter' &&
        !i.carCode &&
        ((i.type === AssetType.CAR_SKIN && i.modelCode && kitItemsOf(i).length) ||
          i.type === AssetType.DECAL),
    );
    const active = new Set(
      (
        await h.app
          .get(AssetDataService)
          .findActiveByItemCodes(pool.map((i) => i.code))
      ).map((r) => r.metaData?.itemCode),
    );
    const owned = await inventory(captain);
    const free = pool.filter(
      (i) =>
        active.has(i.code) &&
        !ids(owned[FIELD_BY_TYPE.get(i.type!)!.own]).includes(i.assetId!),
    );
    car = free.find((i) => i.type === AssetType.CAR_SKIN)!;
    decal = free.find((i) => i.type === AssetType.DECAL)!;
    expect(car && decal).toBeTruthy();
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    await col('wallet_transactions')
      .deleteMany({ userId: { $in: [oid(captain), oid(second), oid(older)] } })
      .catch(() => undefined);
    await closeHarness(h);
  }, 180000);

  it('a stand-in: the level is recorded, not ready in the level table, and nothing is handed over', async () => {
    const paid = await h.app.get(LevelRewardService).grantLevel(captain.mongoId, 5);
    expect(paid.item?.status).toBe('pending_catalog');
    expect((await grant(captain, 1))?.item.status).toBe('pending_catalog');
    expect(await rcRows(captain)).toBe(1);

    const rows = await levelTable();
    expect(rows.filter((r) => !r.placeholder).map((r) => r.level)).toEqual([12]);
    expect(await handOver.run()).toBe(0);
    expect(await inbox(captain)).toHaveLength(0);
  });

  it('the items ship: L1 and L5 arrive once, one message each, no RC; the car has its kit', async () => {
    setItem(1, decal.code);
    setItem(5, car.code);
    const ready = await levelTable();
    expect(ready.filter((r) => !r.placeholder).map((r) => r.level)).toEqual([1, 5, 12]);

    // L1 of the three guests + L5 of the captain.
    expect(await handOver.run()).toBe(4);
    expect(await handOver.run()).toBe(0);

    expect(await grant(captain, 5)).toMatchObject({
      status: 'complete',
      rc: { base: 50 },
      item: { itemCode: car.code, status: 'granted', assetId: car.assetId },
      meta: {
        level: 5,
        handOver: {
          from: LEVEL_REWARDS_DEFAULTS.levels[4].item_id,
          at: expect.any(Date) as Date,
          done: true,
        },
      },
    });
    expect(await rcRows(captain)).toBe(1);

    const inv = await inventory(captain);
    expect(ids(inv.ownDecals)).toContain(decal.assetId);
    expect(inv.ownCarSkins).toContainEqual(
      expect.objectContaining({ assetId: car.assetId, source: 'level_up' }),
    );
    const model = CATALOG_BY_CODE.get(car.modelCode!)!.assetId!;
    expect(ids(inv.ownCars)).toContain(model);
    for (const k of kitItemsOf(car)) {
      expect(ids(inv[FIELD_BY_TYPE.get(k.type!)!.own])).toContain(k.assetId);
    }
    const config = (await col('car-configs').findOne({
      userId: oid(captain),
      skinAssetId: car.assetId,
    })) as Doc;
    const rims = kitItemsOf(car).find((k) => k.kitSlot === 'rims');
    if (rims) {
      expect(config.eqpRims).toBe(rims.assetId);
      expect(config.defaultConfig.eqpRims).toBe(rims.assetId);
    }

    const messages = await inbox(captain);
    expect(messages.map((m) => m.title).sort()).toEqual([
      'Your Level 1 reward is here',
      'Your Level 5 reward is here',
    ]);
    expect(messages.find((m) => m.vars.level === 5)).toMatchObject({
      body: `${car.name} is now in your Garage.`,
      deeplink: 'sultanx://garage',
      vars: { item_code: car.code },
    });
  });

  it('stopped before the message: a later run sends it, the item is not given twice', async () => {
    await h.app.get(LevelRewardService).grantLevel(second.mongoId, 7);
    setItem(7, car.code); // ships after the level-up
    const write = jest
      .spyOn(h.app.get(InboxService), 'write')
      .mockRejectedValueOnce(new Error('stopped'));
    expect(await handOver.run()).toBe(0);
    write.mockRestore();
    expect(await grant(second, 7)).toMatchObject({
      item: { status: 'granted' },
      meta: { handOver: { done: false, tries: 1 } },
    });
    expect(await handOver.run()).toBe(0);

    await col('reward_grants').updateOne(
      { grantKey: `level_up:${second.mongoId}:7` },
      { $set: { 'meta.handOver.at': new Date(Date.now() - HAND_OVER_RETRY_MS - 60_000) } },
    );
    expect(await handOver.run()).toBe(1);
    const inv = await inventory(second);
    expect(ids(inv.ownCarSkins).filter((id) => id === car.assetId)).toHaveLength(1);
    expect((await inbox(second)).map((m) => m.vars.level).sort()).toEqual([1, 7]);
  });

  it('an older account without level rows: the migration adds them, the hand-over fills them', async () => {
    await col('reward_grants').deleteMany({ userId: oid(older), kind: 'level_up' });
    await col('users').updateOne({ _id: oid(older) }, { $set: { level: 6 } });
    // The real database, with only this account visible as a user.
    const real = h.connection.db!;
    const db = {
      collection: (name: string) =>
        name === 'users'
          ? {
              find: (_f: Doc, o: Doc) =>
                real.collection('users').find({ _id: oid(older) }, o),
            }
          : real.collection(name),
    };
    await migration.up(db, null, { settleMs: 0 });
    await migration.up(db, null, { settleMs: 0 });
    const rows = await col('reward_grants')
      .find({ userId: oid(older), kind: 'level_up' })
      .sort({ 'meta.level': 1 })
      .toArray();
    expect(rows.map((r) => [r.meta.level, r.rc, r.item.status])).toEqual(
      [1, 2, 3, 4, 5, 6].map((l) => [l, null, 'pending_catalog']),
    );

    expect(await handOver.run()).toBe(2);
    expect((await grant(older, 5))?.item.status).toBe('granted');
    expect((await grant(older, 4))?.item.status).toBe('pending_catalog');
    expect(await rcRows(older)).toBe(0);
    // L1's Decal was given in the second test: still one copy.
    const inv = await inventory(older);
    expect(ids(inv.ownDecals).filter((id) => id === decal.assetId)).toHaveLength(1);
  });

  it('the job reads its rows through the partial index', async () => {
    const plan = (await col('reward_grants')
      .find({
        kind: 'level_up',
        'item.status': 'pending_catalog',
        'meta.level': { $in: [5] },
      })
      .sort({ 'meta.level': 1, _id: 1 })
      .explain('queryPlanner')) as Doc;
    expect(JSON.stringify(plan.queryPlanner.winningPlan)).toContain('waiting_level_items');
  });
});
