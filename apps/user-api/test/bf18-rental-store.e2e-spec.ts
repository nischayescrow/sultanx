/**
 * BF18 · Rental + Store follow-ups (GDD 2026-11-26; Ashish §30 / §35) against
 * the development Mongo (transactions on, as on the servers):
 * - Car Trial #10: the STO-08 nudge is asked once per car, before paying for
 *   the 3rd rental (`POST /store/rentals/nudge/:code`);
 * - Store Design #12: a Re-Drop vote is final (a repeat changes nothing,
 *   there is no undo route);
 * - Notifications NT-013: in the Re-Drop week the voters of a returning item
 *   get 'Your vote won' once (Inbox + push), View → store/drop/{id};
 * - Car Trial #13: a Re-Drop week is a sale window for a Limited car
 *   (rentable and test-drivable then, not before);
 * - Store Design #13: the Re-Drop sits on the 3rd Thursday (July 2027: the
 *   1st is a Thursday, so the 15th).
 * Store time is moved with STORE_TIME_OFFSET_DAYS and the `store` config is
 * stubbed in-process (no config write); pushes are stubbed (nothing queued).
 * The guests and every row the run wrote are removed afterwards.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand bf18-rental-store
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { StoreRowsGuard } from './utils/store-rows-guard';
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
import { STORE_ITEMS } from '../src/modules/store/front/store-items';
import {
  redropSlot,
  redropSlotIssue,
} from '../src/modules/store/front/store-calendar';
import { RedropNoticeService } from '../src/modules/store/front/redrop-notice.service';
import { NotifTriggerService } from '../src/modules/notif/notif-trigger.service';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { signUp } from './utils/sign-up';

const DAY = 86_400_000;
/** Saturday after DROP-15 (29 Apr): 5 Epic released, the Limited Royal in its drop week. */
const STORE_DAY = new Date('2027-05-01T08:00:00.000Z');
/** RD-2027-07: 1 Jul 2027 is a Thursday, so the 3rd Thursday is the 15th (8 PM GST). */
const REDROP_AT = redropSlot(2027, 6);
/** Monday 12 Jul 2027, 12:00 GST: the Re-Drop week, before it opens. */
const NOTICE_DAY = new Date('2027-07-12T08:00:00.000Z');
/** Saturday 17 Jul 2027: inside the Re-Drop week. */
const REDROP_DAY = new Date('2027-07-17T08:00:00.000Z');
/** Saturday 3 Jul 2027: the Limited car rests (no Re-Drop yet). */
const RESTING_DAY = new Date('2027-07-03T08:00:00.000Z');

type Card = {
  itemCode: string;
  rarity: string;
  priceRg: number | null;
  limited?: boolean;
};

describe('BF18 rental + store follow-ups (e2e)', () => {
  let h: E2eHarness;
  /** BF68: puts the shared Store rows back (taken before the first write). */
  let storeGuard: StoreRowsGuard | undefined;
  let wallet: WalletService;
  const guests: GuestSession[] = [];
  const restore: jest.SpyInstance[] = [];
  const pushes: { userId: string; nt: string; triggerRef: string }[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  const prevTx = process.env.MONGO_TRANSACTIONS;
  const BASE_CFG = {
    ...STORE_DEFAULTS,
    daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
    rentals: RENTALS_DEFAULTS,
  };
  let storeCfg: typeof BASE_CFG = BASE_CFG;
  const limitedCar = STORE_ITEMS.find(
    (i) => i.type === AssetType.CAR_SKIN && i.limited && i.priceRg !== null,
  )!;
  const REDROP = {
    id: 'RD-2027-07',
    name: 'Royal Return',
    at: REDROP_AT.toISOString(),
    items: [limitedCar?.code, 'EXH-006', 'UGL-006'],
  };

  const storeDay = (at: Date) => {
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (at.getTime() - Date.now()) / DAY,
    );
  };
  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'put' | 'delete' | 'patch',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const credit = (s: GuestSession, amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency.RG,
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'bf18_e2e',
      idempotencyKey: `bf18-e2e:${s.mongoId}:${amount}:${Math.random()}`,
    });
  const key = (tag: string) => `bf18-e2e-${tag}-${Date.now()}-${Math.random()}`;
  const rent = (s: GuestSession, carCode: string, days: number) =>
    call(s, 'post', '/store/rentals', {
      carCode,
      days,
      idempotencyKey: key(`r${days}`),
    });
  const detail = async (s: GuestSession, code: string) => {
    const res = await call(s, 'get', `/store/item/${code}`);
    expect(res.status).toBe(200);
    return res.body.data;
  };
  /** Dev sign-ups own most store items (dev default set): the guest drops them. */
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
      .updateOne(
        { userId: new Types.ObjectId(s.mongoId) },
        { $pull: pull as never },
      );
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
  const inbox = async (s: GuestSession) => {
    const res = await call(s, 'get', '/v1/notif/inbox');
    expect(res.status).toBe(200);
    return res.body.data as {
      type: string;
      nt: string | null;
      title: string;
      body: string;
      deeplink: string | null;
      vars: Record<string, unknown>;
    }[];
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
    // no push is queued on the shared dev Redis: record them instead
    const notif = h.app.get(NotifTriggerService);
    restore.push(
      jest.spyOn(notif, 'push').mockImplementation((req) => {
        pushes.push({
          userId: req.userId,
          nt: req.nt,
          triggerRef: req.triggerRef,
        });
        return Promise.resolve();
      }),
    );
    expect(limitedCar).toBeDefined();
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
        'inbox_messages',
      ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
    ]);
    await closeHarness(h);
  }, 120000);

  it('the Re-Drop of July 2027 sits on the 3rd Thursday: the 15th (the 1st is a Thursday)', () => {
    expect(REDROP.at).toBe('2027-07-15T16:00:00.000Z');
    expect(redropSlotIssue(REDROP)).toBeNull();
  });

  it('STO-08 nudge: asked once per car, before paying for the 3rd rental', async () => {
    storeCfg = BASE_CFG;
    storeDay(STORE_DAY);
    const s = await guest('bf18-nudge');
    const cat = await call(s, 'get', '/store/catalog?sort=price_asc');
    expect(cat.status).toBe(200);
    const epics = (cat.body.data.cars as Card[]).filter(
      (c) => c.rarity === 'epic' && !c.limited,
    );
    expect(epics.length).toBeGreaterThanOrEqual(2);
    const [car, other] = epics;
    await credit(s, 150 * 3);

    expect((await rent(s, car.itemCode, 1)).status).toBe(200);
    expect((await detail(s, car.itemCode)).rent.nudge).toBe(false);
    expect((await rent(s, car.itemCode, 1)).status).toBe(200);
    // before paying for the 3rd: the nudge is asked for
    let d = await detail(s, car.itemCode);
    expect(d.rent.history).toMatchObject({ count: 2, rg: 300 });
    expect(d.rent.nudge).toBe(true);
    // the client showed STO-08 → once per car
    const shown = await call(s, 'post', `/store/rentals/nudge/${car.itemCode}`);
    expect(shown.status).toBe(200);
    expect(shown.body.data).toEqual({
      carCode: car.itemCode,
      shown: true,
      first: true,
    });
    d = await detail(s, car.itemCode);
    expect(d.rent.nudge).toBe(false);
    const again = await call(s, 'post', `/store/rentals/nudge/${car.itemCode}`);
    expect(again.body.data.first).toBe(false);
    // a later session (a new detail read) does not ask again
    expect((await detail(s, car.itemCode)).rent.nudge).toBe(false);
    // the 3rd rental itself goes through as usual; afterwards never again
    expect((await rent(s, car.itemCode, 1)).status).toBe(200);
    d = await detail(s, car.itemCode);
    expect(d.rent.history.count).toBe(3);
    expect(d.rent.nudge).toBe(false);
    // another car has its own once
    expect((await detail(s, other.itemCode)).rent.nudge).toBe(false);
    // a bad code is refused
    const bad = await call(s, 'post', '/store/rentals/nudge/EXH-006');
    expect(bad.status).toBe(400);
  }, 180000);

  it('NT-013: in the Re-Drop week each voter of a returning item gets “Your vote won” once', async () => {
    storeCfg = { ...BASE_CFG, redrops: [REDROP] };
    storeDay(NOTICE_DAY);
    const voter = await guest('bf18-voter');
    const bystander = await guest('bf18-bystander');
    // EXH-006 (Royal Limited accessory) rests since the launch week
    const vote = await call(voter, 'post', '/store/archive/EXH-006/vote');
    expect(vote.status).toBe(200);
    expect(vote.body.data).toMatchObject({ voted: true, created: true });

    const sweep = h.app.get(RedropNoticeService);
    const sent = await sweep.sweep();
    expect(sent).toBeGreaterThanOrEqual(1);
    const msgs = (await inbox(voter)).filter((m) => m.type === 'redrop_vote');
    expect(msgs).toHaveLength(1);
    const name = catalogItem('EXH-006')!.name;
    expect(msgs[0]).toMatchObject({
      nt: 'NT-013',
      title: 'Your vote won',
      body: `${name} is back in the Store this Thursday.`,
      deeplink: 'sultanx://store/drop/RD-2027-07',
    });
    expect(pushes).toContainEqual({
      userId: voter.mongoId,
      nt: 'NT-013',
      triggerRef: 'redrop:RD-2027-07:EXH-006',
    });
    // not a voter: nothing
    expect(
      (await inbox(bystander)).filter((m) => m.type === 'redrop_vote'),
    ).toHaveLength(0);
    // once: a second sweep sends nothing new
    const before = pushes.length;
    await sweep.sweep();
    expect(pushes.length).toBe(before);
    expect(
      (await inbox(voter)).filter((m) => m.type === 'redrop_vote'),
    ).toHaveLength(1);
    const row = await h.connection
      .collection('store_slots')
      .findOne({ slot: 'redrop_notice', period: 'RD-2027-07' });
    expect(row).not.toBeNull();
  }, 180000);

  it('a Re-Drop vote is final: a repeat changes nothing and there is no undo', async () => {
    storeCfg = BASE_CFG;
    storeDay(RESTING_DAY);
    const s = await guest('bf18-final');
    const first = await call(s, 'post', '/store/archive/UGL-006/vote');
    expect(first.body.data).toMatchObject({ voted: true, created: true });
    const repeat = await call(s, 'post', '/store/archive/UGL-006/vote');
    expect(repeat.body.data).toMatchObject({ voted: true, created: false });
    const undo = await call(s, 'delete', '/store/archive/UGL-006/vote');
    expect(undo.status).toBe(404);
    const rows = await h.connection
      .collection('store_votes')
      .find({ userId: new Types.ObjectId(s.mongoId), itemCode: 'UGL-006' })
      .toArray();
    expect(rows).toHaveLength(1);
    const arch = await call(s, 'get', '/store/archive?space=items');
    const card = (
      arch.body.data.items as { card: { itemCode: string }; voted: boolean }[]
    ).find((i) => i.card.itemCode === 'UGL-006');
    expect(card?.voted).toBe(true);
  }, 120000);

  it('Car Trial #13: a Limited car is rentable and test-drivable in its Re-Drop week, not while it rests', async () => {
    const s = await guest('bf18-limited');
    // resting (its drop week is over, no Re-Drop): neither
    storeCfg = BASE_CFG;
    storeDay(RESTING_DAY);
    let d = await detail(s, limitedCar.code);
    expect(d.rent.eligible).toBe(false);
    expect(d.testDrive.eligible).toBe(false);
    const refused = await rent(s, limitedCar.code, 1);
    expect(refused.status).toBe(403);

    // the Re-Drop week of RD-2027-07: both
    storeCfg = { ...BASE_CFG, redrops: [REDROP] };
    storeDay(REDROP_DAY);
    d = await detail(s, limitedCar.code);
    expect(d.rent.eligible).toBe(true);
    expect(d.testDrive.eligible).toBe(true);
    // a Test Drive opens (and ends) on it
    const td = await call(s, 'post', '/store/test-drives', {
      carCode: limitedCar.code,
    });
    expect(td.status).toBe(200);
    const end = await call(
      s,
      'post',
      `/store/test-drives/${td.body.data.sessionId as string}/end`,
      { drivenS: 0 },
    );
    expect(end.status).toBe(200);
    // and it rents (RG, list price)
    const price = RENTALS_DEFAULTS.prices.royal.d1;
    await credit(s, price);
    const rented = await rent(s, limitedCar.code, 1);
    expect(rented.status).toBe(200);
  }, 180000);
});
