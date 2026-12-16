/**
 * G07 · Test Drive + rental against the development Mongo (transactions on,
 * as on the servers):
 * - rent 1 / 3 / 7 days → RG −150 / −360 / −650 once (a retry charges
 *   nothing), never RC; the car is in the Garage (source `rental`) with its
 *   kit, and the Store still sells it;
 * - Rare cars are refused; a rental is never discounted (live Seasonal Sale);
 * - the 3rd rental of a car carries the nudge data (Car Trial #10);
 * - the rented car is the driven car and gets a ranked Duel ticket; at expiry
 *   it leaves (rental-ended), the driven car falls back, the Store rents it again;
 * - buying while rented converts it and keeps the customization (#9);
 * - the Day 5 rental never stacks with a paid one (#12);
 * - the Test Drive budget counts only driven seconds, closes the drive when
 *   it runs out and then refuses (Ashish 2026-10-22).
 * Store time is moved with STORE_TIME_OFFSET_DAYS (released cars) and the
 * `store` config is stubbed in-process (no config write). The guests and
 * every row the run wrote are removed afterwards.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand g07-rental
 */
import request from 'supertest';
import { Types } from 'mongoose';
import { Queue } from 'bullmq';
import type Redis from 'ioredis';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { StoreRowsGuard } from './utils/store-rows-guard';
import { BULLMQ_REDIS } from '../src/modules/redis/redis.constant';
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { RemoteConfigService } from '../src/modules/config/config.service';
import {
  RENTALS_DEFAULTS,
  STORE_DEFAULTS,
} from '../src/modules/config/keys/store.schema';
import { catalogItem } from '../src/modules/catalog/catalog.data';
import { ClockService } from '../src/modules/clock/clock.service';
import { MatchService } from '../src/modules/match/match.service';
import { StoreRentalService } from '../src/modules/store/rental/store-rental.service';
import { STORE_ITEMS } from '../src/modules/store/front/store-items';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { signUp } from './utils/sign-up';

const DAY = 86_400_000;
/** Saturday after DROP-15 (29 Apr): 5 Epic, 4 Legendary and the Limited Royal released. */
const STORE_DAY = new Date('2027-05-01T08:00:00.000Z');

type Card = {
  itemCode: string;
  rarity: string;
  priceRg: number | null;
  listRg: number | null;
  deal: { pct: number } | null;
  limited?: boolean;
};
type Owned = { itemCode: string | null; source: string; assetType: string };

describe('G07 test drive + rental (e2e)', () => {
  let h: E2eHarness;
  /** BF68: puts the shared Store rows back (taken before the first write). */
  let storeGuard: StoreRowsGuard | undefined;
  let cap: GuestSession;
  let wallet: WalletService;
  const guests: GuestSession[] = [];
  const matchIds: string[] = [];
  const restore: jest.SpyInstance[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  const prevTx = process.env.MONGO_TRANSACTIONS;
  const BASE_CFG = {
    ...STORE_DEFAULTS,
    daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
    rentals: RENTALS_DEFAULTS,
  };
  let storeCfg: typeof BASE_CFG = BASE_CFG;
  let epics: Card[] = [];
  let rare: Card;

  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'put' | 'delete' | 'patch',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const balances = async (s: GuestSession) => {
    const res = await call(s, 'get', '/wallet/balances');
    return {
      rc: res.body.data.totalRc as number,
      rg: res.body.data.totalRg as number,
    };
  };
  const credit = (s: GuestSession, amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency.RG,
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'g07_e2e',
      idempotencyKey: `g07-e2e:${s.mongoId}:${amount}:${Math.random()}`,
    });
  const owned = async (s: GuestSession) => {
    const res = await call(s, 'get', '/inventory/user/items');
    expect(res.status).toBe(200);
    return res.body.data.items as Owned[];
  };
  const loadout = async (s: GuestSession) => {
    const res = await call(s, 'get', '/inventory/user/loadout');
    expect(res.status).toBe(200);
    return res.body.data as {
      selectedCar: { carSkinAssetId: number | null };
      cars: { carSkinAssetId: number; rims?: number | null }[];
    };
  };
  const orders = (s: GuestSession) =>
    h.connection
      .collection('store_orders')
      .find({ userId: new Types.ObjectId(s.mongoId) })
      .toArray();
  const rentalRows = (s: GuestSession, carCode: string) =>
    h.connection
      .collection('store_rentals')
      .find({ userId: new Types.ObjectId(s.mongoId), carCode })
      .sort({ createdAt: 1 })
      .toArray();
  const rcCredits = (s: GuestSession) =>
    h.connection
      .collection('wallet_transactions')
      .find({
        userId: new Types.ObjectId(s.mongoId),
        currency: 'RC',
        direction: 'CREDIT',
        source: { $ne: WalletSource.ADMIN },
      })
      .toArray();
  const key = (tag: string) => `g07-e2e-${tag}-${Date.now()}`;
  const rent = (
    s: GuestSession,
    carCode: string,
    days: number,
    k = key(`r${days}`),
  ) => call(s, 'post', '/store/rentals', { carCode, days, idempotencyKey: k });
  const detail = async (s: GuestSession, code: string) => {
    const res = await call(s, 'get', `/store/item/${code}`);
    expect(res.status).toBe(200);
    return res.body.data;
  };
  const skinOf = (code: string) => catalogItem(code)!.assetId!;
  /**
   * Dev sign-ups own most store items (dev default set): the throwaway guest
   * drops every store item, cars too (their models stay), and drives the
   * starter car (CAR-001).
   */
  const unown = async (s: GuestSession) => {
    const pull: Record<string, unknown> = {};
    for (const item of STORE_ITEMS) {
      if (item.type === AssetType.STICKER) continue;
      const field = FIELD_BY_TYPE.get(item.type!);
      if (!field) continue;
      const ids =
        (pull[field.own] as { assetId: { $in: number[] } } | undefined)?.assetId
          .$in ?? [];
      pull[field.own] = { assetId: { $in: [...ids, item.assetId!] } };
    }
    const starter = catalogItem('CAR-001')!;
    const model = catalogItem(starter.modelCode!)!;
    // and the configs sign-up made for those cars (a Captain who never owned
    // a car has none)
    const storeSkins = STORE_ITEMS.filter(
      (i) => i.type === AssetType.CAR_SKIN,
    ).map((i) => i.assetId!);
    await h.connection.collection('car-configs').deleteMany({
      userId: new Types.ObjectId(s.mongoId),
      skinAssetId: { $in: storeSkins },
    });
    await h.redis.del(`carConfigData:user:${s.mongoId}`);
    await h.connection
      .collection('player-inventory')
      .updateOne({ userId: new Types.ObjectId(s.mongoId) }, { $pull: pull });
    await h.connection.collection('player-inventory').updateOne(
      {
        userId: new Types.ObjectId(s.mongoId),
        'ownCarSkins.assetId': starter.assetId,
      },
      { $set: { eqpGlobalSkin: starter.assetId, eqpCar: model.assetId } },
    );
    await h.redis.del(`playerInventoryData:user:mongo:${s.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${s.mongoId}`);
  };
  const guest = async (label: string) => {
    const s = await h.auth(label);
    guests.push(s);
    await unown(s);
    await signUp(h.connection, s); // TC-827: RG rentals need a sign-up
    return s;
  };
  /** Ends a rental now (as the sweep would after its term). */
  const runOut = async (s: GuestSession, carCode: string) => {
    await h.connection.collection('store_rentals').updateMany(
      {
        userId: new Types.ObjectId(s.mongoId),
        carCode,
        status: 'active',
      },
      { $set: { endsAt: new Date(Date.now() - 1000) } },
    );
    const list = await call(s, 'get', '/store/rentals');
    expect(list.status).toBe(200);
    return list.body;
  };

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    storeGuard = new StoreRowsGuard(h.connection);
    await storeGuard.snapshot();
    wallet = h.app.get(WalletService);
    const config = h.app.get(RemoteConfigService);
    const real = config.get.bind(config);
    restore.push(
      jest
        .spyOn(config, 'get')
        .mockImplementation(((k: string) =>
          k === 'store'
            ? Promise.resolve(storeCfg)
            : real(k as never)) as never),
    );
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (STORE_DAY.getTime() - Date.now()) / DAY,
    );
    cap = await guest('g07-captain');
    const cat = await call(cap, 'get', '/store/catalog?sort=price_asc');
    expect(cat.status).toBe(200);
    const cars = cat.body.data.cars as Card[];
    epics = cars.filter((c) => c.rarity === 'epic' && !c.limited);
    rare = cars.find((c) => c.rarity === 'rare')!;
    expect(epics.length).toBeGreaterThanOrEqual(5);
    expect(rare).toBeDefined();
  }, 180000);

  afterAll(async () => {
    restore.forEach((s) => s.mockRestore());
    if (prevOffset === undefined) delete process.env.STORE_TIME_OFFSET_DAYS;
    else process.env.STORE_TIME_OFFSET_DAYS = prevOffset;
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    // Also when beforeAll or a test failed; does nothing without a snapshot.
    await storeGuard
      ?.restore()
      .catch((err: unknown) => console.error('store rows NOT restored', err));
    const deadlines = new Queue('match-deadline', {
      connection: h.app.get<Redis>(BULLMQ_REDIS),
    });
    for (const m of matchIds) {
      for (const kind of ['start', 'end']) {
        await deadlines.remove(`${m}-${kind}`).catch(() => undefined);
      }
    }
    await deadlines.close();
    const ids = guests.map((g) => new Types.ObjectId(g.mongoId));
    const db = h.connection;
    await Promise.all([
      ...[
        'store_orders',
        'store_players',
        'store_votes',
        'store_rentals',
        'store_test_drives',
        'wallet_transactions',
        'car-configs',
        'play_sessions',
      ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
      db.collection('matches').deleteMany({
        _id: { $in: matchIds.map((m) => new Types.ObjectId(m)) },
      }),
    ]);
    await closeHarness(h);
  }, 120000);

  it('rent 1 / 3 / 7 days: RG −150 / −360 / −650 once, never RC; a retry charges nothing; the 3rd carries the nudge', async () => {
    const car = epics[0];
    await credit(cap, 150 + 360 + 650);
    const before = await balances(cap);

    const k1 = key('d1');
    const r1 = await rent(cap, car.itemCode, 1, k1);
    expect(r1.status).toBe(200);
    expect(r1.body.data).toMatchObject({ replay: false, price: 150 });
    expect(r1.body.data.rental).toMatchObject({
      carCode: car.itemCode,
      kind: 'paid',
      days: 1,
      state: 'active',
      rentalN: 1,
    });
    expect(r1.body.data.balances).toEqual({
      rc: before.rc,
      rg: before.rg - 150,
    });
    // a retry with the same key is the same rental: nothing charged
    const again = await rent(cap, car.itemCode, 1, k1);
    expect(again.status).toBe(200);
    expect(again.body.data.replay).toBe(true);
    expect(await balances(cap)).toEqual({ rc: before.rc, rg: before.rg - 150 });

    // the car is in the Garage as a rental, with its kit; the Store still sells it
    const mine = await owned(cap);
    expect(mine).toContainEqual(
      expect.objectContaining({ itemCode: car.itemCode, source: 'rental' }),
    );
    for (const kit of catalogItem(car.itemCode)!.kit ?? []) {
      expect(mine).toContainEqual(
        expect.objectContaining({ itemCode: kit, source: 'rental' }),
      );
    }
    const lo = await loadout(cap);
    expect(lo.cars.map((c) => c.carSkinAssetId)).toContain(
      skinOf(car.itemCode),
    );
    const d1 = await detail(cap, car.itemCode);
    expect(d1.state).toBe('buyable');
    expect(d1.rent).toMatchObject({
      eligible: true,
      prices: { d1: 150, d3: 360, d7: 650 },
      rental: { state: 'active', days: 1 },
      history: { count: 1, rg: 150 },
      nudge: false,
    });
    expect(d1.testDrive.eligible).toBe(false); // rented: drive it from the Garage

    // renting again resets the term (Car Trial #6): 3 days from now, not 1 + 3
    const r3 = await rent(cap, car.itemCode, 3);
    expect(r3.status).toBe(200);
    expect(r3.body.data.price).toBe(360);
    const ends3 = Date.parse(r3.body.data.rental.endsAt);
    expect(Math.abs(ends3 - (Date.now() + 3 * DAY))).toBeLessThan(60_000);
    const d2 = await detail(cap, car.itemCode);
    expect(d2.rent).toMatchObject({
      history: { count: 2, rg: 510 },
      nudge: true,
    });

    const r7 = await rent(cap, car.itemCode, 7);
    expect(r7.status).toBe(200);
    expect(r7.body.data).toMatchObject({ price: 650, rental: { rentalN: 3 } });
    expect(await balances(cap)).toEqual({
      rc: before.rc,
      rg: before.rg - 150 - 360 - 650,
    });
    const rows = await rentalRows(cap, car.itemCode);
    expect(rows.map((r) => [r.days, r.priceRg, r.status])).toEqual([
      [1, 150, 'ended'],
      [3, 360, 'ended'],
      [7, 650, 'active'],
    ]);
    const paid = (await orders(cap)).filter((o) => o.kind === 'rental');
    expect(paid).toHaveLength(3);
    paid.forEach((o) => {
      expect(o.currency).toBe('RG');
      expect(o.deal).toBeNull();
      expect(o.listPrice).toBe(o.price);
      expect(o.sku).toMatch(/^rental:CAR-\d{3}:[137]d$/);
    });
    expect(await rcCredits(cap)).toHaveLength(0);
  });

  it('Rare cars are refused; nothing is charged', async () => {
    const before = await balances(cap);
    const res = await rent(cap, rare.itemCode, 1);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('NOT_RENTABLE');
    expect(await balances(cap)).toEqual(before);
    const d = await detail(cap, rare.itemCode);
    expect(d.rent.eligible).toBe(false);
    expect(d.testDrive.eligible).toBe(true); // Rare: Test Drive + Buy
  });

  it('never discounted: a live Seasonal Sale on the car leaves the rental at list price', async () => {
    const car = epics[1];
    storeCfg = {
      ...BASE_CFG,
      sales: [
        {
          id: 'SAL-01',
          name: 'G07 e2e sale',
          starts_at: new Date(STORE_DAY.getTime() - DAY).toISOString(),
          ends_at: new Date(STORE_DAY.getTime() + 2 * DAY).toISOString(),
          items: [{ item: car.itemCode, pct: 25 }],
        },
      ],
    };
    try {
      const d = await detail(cap, car.itemCode);
      expect(d.card.deal).not.toBeNull(); // the car itself is on sale
      const s = await guest('g07-sale');
      await credit(s, 150);
      const res = await rent(s, car.itemCode, 1);
      expect(res.status).toBe(200);
      expect(res.body.data.price).toBe(150);
      expect(await balances(s)).toMatchObject({ rg: 0 });
      const [o] = (await orders(s)).filter((x) => x.kind === 'rental');
      expect(o.deal).toBeNull();
    } finally {
      storeCfg = BASE_CFG;
    }
  });

  it('a rented car is the driven car and gets a ranked Duel ticket; at expiry it leaves, the driven car falls back, the Store rents it again', async () => {
    const car = epics[2];
    const s = await guest('g07-ranked');
    const other = await guest('g07-ranked-b');
    await credit(s, 150);
    const prev = (await loadout(s)).selectedCar.carSkinAssetId;
    expect((await rent(s, car.itemCode, 1)).status).toBe(200);
    const eq = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'car',
      assetId: skinOf(car.itemCode),
    });
    expect(eq.status).toBe(200);
    expect((await loadout(s)).selectedCar.carSkinAssetId).toBe(
      skinOf(car.itemCode),
    );

    // ranked Drift Duel ticket with the rented car (scoring ignores the car)
    const sessions: string[] = [];
    for (const p of [s, other]) {
      const ps = await call(p, 'post', '/play-sessions', {
        reason: 'cold_start',
      });
      expect(ps.status).toBeLessThan(300);
      sessions.push(ps.body.data.play_session_id);
    }
    const fusion = `fs-g07-${Date.now().toString(36)}`;
    const match = await h.app.get(MatchService).createQueued({
      mode: 'drift_duel',
      fusionSession: fusion,
      reserved: [s.mongoId, other.mongoId],
      aiFill: 0,
      botRank: 0,
    } as never);
    matchIds.push(String((match as { _id: unknown })._id));
    const t = await call(s, 'post', '/matches/tickets', {
      request_id: `7f1c2c5e-3c1a-4b7e-9a4f-${Date.now().toString(16).slice(-12).padStart(12, '0')}`,
      mode: 'drift_duel',
      room_kind: 'auto',
      fusion_session: fusion,
      play_session_id: sessions[0],
      car_instance_id: car.itemCode,
      client_build: 120,
    });
    expect(t.status).toBe(200);
    expect(t.body.data.claims).toMatchObject({
      mode: 'drift_duel',
      ranked: true,
    });

    // the term runs out
    const list = await runOut(s, car.itemCode);
    expect(list.data).toEqual([]);
    expect(list.ended).toEqual([
      expect.objectContaining({ carCode: car.itemCode, state: 'expired' }),
    ]);
    const mine = await owned(s);
    expect(mine.find((i) => i.itemCode === car.itemCode)).toBeUndefined();
    for (const kit of catalogItem(car.itemCode)!.kit ?? []) {
      expect(mine.find((i) => i.itemCode === kit)).toBeUndefined();
    }
    const lo = await loadout(s);
    expect(lo.cars.map((c) => c.carSkinAssetId)).not.toContain(
      skinOf(car.itemCode),
    );
    expect(lo.selectedCar.carSkinAssetId).toBe(prev);
    const configs = await h.connection
      .collection('car-configs')
      .find({
        userId: new Types.ObjectId(s.mongoId),
        skinAssetId: skinOf(car.itemCode),
      })
      .toArray();
    expect(configs).toHaveLength(0);
    const refused = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'car',
      assetId: skinOf(car.itemCode),
    });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('GARAGE_CAR_NOT_OWNED');
    // rental-ended: Buy + Rent again in the Store
    const d = await detail(s, car.itemCode);
    expect(d.state).toBe('buyable');
    expect(d.rent).toMatchObject({
      eligible: true,
      rental: { state: 'expired' },
    });
    // the notice is read once
    const rid = list.ended[0].rentalId as string;
    expect((await call(s, 'post', `/store/rentals/${rid}/seen`)).status).toBe(
      200,
    );
    expect((await call(s, 'get', '/store/rentals')).body.ended).toEqual([]);
  });

  it('buying while rented converts it: full price, rows become store / kit, customization stays, expiry no longer touches it', async () => {
    const car = epics[3];
    const s = await guest('g07-convert');
    await credit(s, 150 + 3000);
    expect((await rent(s, car.itemCode, 1)).status).toBe(200);
    // customize: empty the rims on the rented car
    const cust = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'rims',
      assetId: null,
      carSkinAssetId: skinOf(car.itemCode),
    });
    expect(cust.status).toBe(200);
    const buy = await call(s, 'post', '/store/purchase', {
      itemCode: car.itemCode,
      currency: 'RG',
      idempotencyKey: key('convert'),
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data).toMatchObject({ price: 3000 });
    expect(await balances(s)).toMatchObject({ rg: 0 });
    const mine = await owned(s);
    expect(mine).toContainEqual(
      expect.objectContaining({ itemCode: car.itemCode, source: 'store' }),
    );
    for (const kit of catalogItem(car.itemCode)!.kit ?? []) {
      expect(mine).toContainEqual(
        expect.objectContaining({ itemCode: kit, source: 'kit' }),
      );
    }
    expect((await rentalRows(s, car.itemCode)).map((r) => r.status)).toEqual([
      'converted',
    ]);
    const lo = await loadout(s);
    const c = lo.cars.find((x) => x.carSkinAssetId === skinOf(car.itemCode));
    expect(c).toBeDefined();
    expect(c!.rims ?? -1).toBe(-1); // the customization stayed
    // its term passing changes nothing now
    await runOut(s, car.itemCode);
    expect(await owned(s)).toContainEqual(
      expect.objectContaining({ itemCode: car.itemCode, source: 'store' }),
    );
    expect((await detail(s, car.itemCode)).state).toBe('owned');
  });

  it('the Day 5 rental never stacks with a paid rental', async () => {
    const car = epics[4];
    const s = await guest('g07-daily');
    const rentals = h.app.get(StoreRentalService);
    const daily = await rentals.grant({
      userId: s.mongoId,
      carId: car.itemCode,
      minutes: 30,
      useBy: new Date(Date.now() + 3 * DAY),
      idempotencyKey: `daily_rental:${s.mongoId}:g07e2e`,
      claimId: 'g07e2e',
    });
    const start = await call(
      s,
      'post',
      `/store/rentals/${daily.rentalId}/start`,
    );
    expect(start.status).toBe(200);
    expect(start.body.data.state).toBe('active');
    expect(await owned(s)).toContainEqual(
      expect.objectContaining({ itemCode: car.itemCode, source: 'rental' }),
    );
    // a paid rental replaces it: its own term from now, never 1 day + 30 min
    await credit(s, 150);
    const paid = await rent(s, car.itemCode, 1);
    expect(paid.status).toBe(200);
    expect(
      Math.abs(Date.parse(paid.body.data.rental.endsAt) - (Date.now() + DAY)),
    ).toBeLessThan(60_000);
    const rows = await rentalRows(s, car.itemCode);
    expect(rows.map((r) => [r.kind, r.status, r.endReason])).toEqual([
      ['daily', 'ended', 'replaced'],
      ['paid', 'active', null],
    ]);
    // the car stays while the paid rental runs
    expect(await owned(s)).toContainEqual(
      expect.objectContaining({ itemCode: car.itemCode, source: 'rental' }),
    );

    // a granted (not driven) Day 5 rental can't start while a paid one runs
    const s2 = await guest('g07-daily-b');
    await credit(s2, 150);
    expect((await rent(s2, car.itemCode, 1)).status).toBe(200);
    const d2 = await rentals.grant({
      userId: s2.mongoId,
      carId: car.itemCode,
      minutes: 30,
      useBy: new Date(Date.now() + 3 * DAY),
      idempotencyKey: `daily_rental:${s2.mongoId}:g07e2e`,
      claimId: 'g07e2e-b',
    });
    const refused = await call(
      s2,
      'post',
      `/store/rentals/${d2.rentalId}/start`,
    );
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toContain('RENTAL_PAID_ACTIVE');
  });

  it('Test Drive: the budget counts only driven seconds, closes the drive when it runs out, then refuses', async () => {
    storeCfg = {
      ...BASE_CFG,
      rentals: { ...RENTALS_DEFAULTS, test_drive_minutes: 1 },
    };
    const clock = h.app.get(ClockService);
    let now = Date.now();
    const tick = jest
      .spyOn(clock, 'now')
      .mockImplementation(() => new Date(now));
    try {
      const s = await guest('g07-testdrive');
      const car = rare.itemCode; // Rare cars test-drive too
      const prev = (await loadout(s)).selectedCar.carSkinAssetId;
      const a = await call(s, 'post', '/store/test-drives', { carCode: car });
      expect(a.status).toBe(200);
      expect(a.body.data).toMatchObject({
        carCode: car,
        budgetS: 60,
        usedS: 0,
        remainingS: 60,
      });
      const sid = a.body.data.sessionId as string;
      // the car is in for the drive and is the driven car
      expect(await owned(s)).toContainEqual(
        expect.objectContaining({ itemCode: car, source: 'test_drive' }),
      );
      expect((await loadout(s)).selectedCar.carSkinAssetId).toBe(skinOf(car));
      const beat = (id: string, drivenS: number) =>
        call(s, 'post', `/store/test-drives/${id}/beat`, { drivenS });

      now += 20_000;
      let b = await beat(sid, 15);
      expect(b.body.data).toMatchObject({ usedS: 15, remainingS: 45 });
      // more than the wall clock since the last report: clamped (10 s + 5 s slack)
      now += 10_000;
      b = await beat(sid, 600);
      expect(b.body.data).toMatchObject({ usedS: 30, remainingS: 30 });
      // paused 30 s (not driving): nothing counts
      now += 30_000;
      b = await beat(sid, 0);
      expect(b.body.data).toMatchObject({ usedS: 30, ended: false });
      const end = await call(s, 'post', `/store/test-drives/${sid}/end`, {
        drivenS: 0,
      });
      expect(end.status).toBe(200);
      expect(end.body.data).toMatchObject({ remainingS: 30, ended: true });
      // the car left, the Captain's own car is back
      expect((await owned(s)).find((i) => i.itemCode === car)).toBeUndefined();
      expect((await loadout(s)).selectedCar.carSkinAssetId).toBe(prev);
      // the Store shows what is left
      const d = await detail(s, car);
      expect(d.testDrive).toMatchObject({
        eligible: true,
        available: true,
        budgetS: 60,
        remainingS: 30,
      });

      // drive again until it runs out mid-drive: closed by the server
      const c = await call(s, 'post', '/store/test-drives', { carCode: car });
      expect(c.status).toBe(200);
      expect(c.body.data.remainingS).toBe(30);
      now += 40_000;
      b = await beat(c.body.data.sessionId as string, 35);
      expect(b.body.data).toMatchObject({
        usedS: 60,
        remainingS: 0,
        ended: true,
      });
      expect((await owned(s)).find((i) => i.itemCode === car)).toBeUndefined();
      // a late end call reads the closed drive
      const late = await call(
        s,
        'post',
        `/store/test-drives/${c.body.data.sessionId as string}/end`,
        { drivenS: 10 },
      );
      expect(late.status).toBe(200);
      expect(late.body.data).toMatchObject({ remainingS: 0, ended: true });

      const used = await call(s, 'post', '/store/test-drives', {
        carCode: car,
      });
      expect(used.status).toBe(409);
      expect(JSON.stringify(used.body)).toContain('TEST_DRIVE_USED');
      expect((await detail(s, car)).testDrive).toMatchObject({
        eligible: true,
        available: false,
        remainingS: 0,
      });
    } finally {
      tick.mockRestore();
      storeCfg = BASE_CFG;
    }
  });
});
