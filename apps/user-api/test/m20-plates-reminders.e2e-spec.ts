/**
 * M20 round 2 against the development Mongo (Ashish Q14 / Q15):
 * - Drop Day feed: the next drop's open time + Remind me state, the live
 *   drop's copies left, the purchase ticker (display names only, never
 *   another Captain's id) and the players-here count;
 * - Remind me on a Drop Day and on an upcoming Crown auction: set / clear
 *   (idempotent), the state comes back on the lists, one push when the
 *   target opens, none for a cleared reminder; guests may use both.
 *
 * The push is captured at `NotifSendService.enqueue` (the trigger's catalog
 * check runs for real; nothing is queued or sent). Plates are random unused
 * IDs; every row this suite adds is deleted.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m20-plates-reminders
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { nextDropWindow } from '../src/modules/plates/plate-pricing';
import { PLATES_DEFAULTS } from '../src/modules/config/keys/plates.schema';
import { PlatesService } from '../src/modules/plates/plates.service';
import { PlateAuctionService } from '../src/modules/plate-auction/plate-auction.service';
import {
  NotifSendService,
  type SendRequest,
} from '../src/modules/notif/notif-send.service';
import {
  CROWN_AUCTION_REMINDER_NT,
  PLATE_DROP_REMINDER_NT,
} from '../src/modules/notif/notif.catalog';

jest.setTimeout(180000);

const COUNTRIES = ['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN'] as const;
const CODES = 'BCDEFGHJKLMNPRSTUVWXYZ'.split('');
const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
const digits = (n: number) =>
  String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));
const sleepUntil = (t: Date) =>
  new Promise((r) =>
    setTimeout(r, Math.max(0, t.getTime() - Date.now() + 500)),
  );

describe('M20 round 2 · Drop Day feed + Remind me (e2e)', () => {
  let h: E2eHarness;
  let wallet: WalletService;
  let liveOps: GuestSession;
  let enqueued: SendRequest[];
  const users: GuestSession[] = [];
  const keys = new Set<string>();
  const auctionIds: Types.ObjectId[] = [];
  const dropIds: Types.ObjectId[] = [];
  const prevTx = process.env.MONGO_TRANSACTIONS;

  const call = (
    s: GuestSession | null,
    method: 'get' | 'post' | 'delete',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url);
    if (s) r.set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const idem = (tag: string) =>
    `m20r2-e2e-${tag}-${Date.now()}-${Math.random()}`.slice(0, 80);
  const credit = (s: GuestSession, amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency.RC,
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'm20_e2e',
      idempotencyKey: `m20r2-e2e:${s.mongoId}:${amount}:${Math.random()}`,
    });
  const captain = async (label: string, signedUp = true) => {
    const s = await h.auth(label);
    users.push(s);
    if (signedUp) {
      await h.connection.collection('userAuthProviders').insertOne({
        userId: new Types.ObjectId(s.mongoId),
        authType: 0,
        authId: `e2e-m20r2-google-${s.mongoId}`,
        metaData: {},
        status: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    return s;
  };
  const freePlate = async (s: GuestSession) => {
    for (let i = 0; i < 20; i++) {
      const q = {
        country: pick(COUNTRIES),
        code: pick(CODES),
        number: digits(5),
      };
      const res = await call(
        s,
        'get',
        `/plates/search?country=${q.country}&code=${q.code}&number=${q.number}`,
      );
      expect(res.status).toBe(200);
      if (res.body.data.plate.status === 'available') {
        keys.add(res.body.data.plate.key);
        return q;
      }
    }
    throw new Error('no free plate found');
  };
  const pushesFor = (nt: string, ref: string) =>
    enqueued.filter((r) => r.nt === nt && r.triggerRef === ref);
  const reminderRows = (targetId: string) =>
    h.connection
      .collection('plate_reminders')
      .find({ targetId: new Types.ObjectId(targetId) })
      .toArray();
  /** Another live or sooner drop on the shared DB would own the feed slots. */
  const otherDropsBefore = (t: Date, mine: string) =>
    h.connection.collection('plate_drops').countDocuments({
      _id: { $ne: new Types.ObjectId(mine) },
      cancelled: false,
      endsAt: { $gt: new Date() },
      startsAt: { $lte: t },
    });

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    wallet = h.app.get(WalletService);
    const send = h.app.get(NotifSendService);
    enqueued = [];
    jest.spyOn(send, 'enqueue').mockImplementation(async (req) => {
      enqueued.push(req);
    });
    liveOps = await captain('m20r2-liveops', false);
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(liveOps.mongoId) },
        { $set: { role: 2 } },
      );
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    const ids = users.map((u) => new Types.ObjectId(u.mongoId));
    const db = h.connection;
    try {
      const stray = await db
        .collection('plate_auctions')
        .find({ plateKey: { $in: [...keys] } }, { projection: { _id: 1 } })
        .toArray();
      for (const s of stray)
        if (!auctionIds.some((id) => id.equals(s._id))) auctionIds.push(s._id);
      await Promise.all([
        db.collection('plate_reminders').deleteMany({ userId: { $in: ids } }),
        db.collection('plates').deleteMany({ key: { $in: [...keys] } }),
        db.collection('plate_drops').deleteMany({ _id: { $in: dropIds } }),
        db
          .collection('plate_auctions')
          .deleteMany({ _id: { $in: auctionIds } }),
        db
          .collection('plate_bids')
          .deleteMany({ auctionId: { $in: auctionIds } }),
        db
          .collection('plate_escrows')
          .deleteMany({ auctionId: { $in: auctionIds } }),
        ...['store_orders', 'wallet_transactions', 'userAuthProviders'].map(
          (c) => db.collection(c).deleteMany({ userId: { $in: ids } }),
        ),
      ]);
      for (const d of dropIds)
        await h.redis.del(`plates:drop:here:${String(d)}`);
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  it('routes need a Captain: 401 without a token', async () => {
    const id = new Types.ObjectId().toHexString();
    expect((await call(null, 'get', '/plates/drops/feed')).status).toBe(401);
    expect(
      (await call(null, 'post', `/plates/drops/${id}/remind`)).status,
    ).toBe(401);
    expect(
      (await call(null, 'delete', `/plate-auction/${id}/remind`)).status,
    ).toBe(401);
  });

  it('Drop Day: Remind me set / clear, one push at open, then the live feed', async () => {
    const c1 = await captain('m20r2-drop-1');
    const c2 = await captain('m20r2-drop-2');
    const guest = await captain('m20r2-drop-guest', false);
    const buyer = await captain('m20r2-drop-buyer');
    await credit(buyer, 5000);
    const q = await freePlate(c1);
    const win = nextDropWindow(
      new Date(Date.now() + 430 * 86_400_000),
      PLATES_DEFAULTS.drop_day,
    );
    const made = await call(liveOps, 'post', '/plates/admin/drops', {
      startsAt: win.startsAt.toISOString(),
      windowHours: 2,
      plates: [{ ...q, copies: 5, ladder: [{ copies: 5, price: 100 }] }],
    });
    expect(made.status).toBe(201);
    const dropId = made.body.data._id as string;
    dropIds.push(new Types.ObjectId(dropId));
    const plateKey = made.body.data.plates[0].key as string;

    // Opens in 25 s (start times never move once set; reminders keep it).
    const opensAt = new Date(Date.now() + 25_000);
    await h.connection.collection('plate_drops').updateOne(
      { _id: new Types.ObjectId(dropId) },
      {
        $set: { startsAt: opensAt, endsAt: new Date(Date.now() + 3_600_000) },
      },
    );
    if ((await otherDropsBefore(opensAt, dropId)) > 0) {
      throw new Error('another drop is live or opens sooner on the dev DB');
    }

    // Set (twice: idempotent), clear, guests too.
    const set1 = await call(c1, 'post', `/plates/drops/${dropId}/remind`);
    expect(set1.status).toBe(200);
    expect(set1.body.data).toEqual({
      reminded: true,
      opensAt: opensAt.toISOString(),
    });
    expect(
      (await call(c1, 'post', `/plates/drops/${dropId}/remind`)).status,
    ).toBe(200);
    expect(
      (await call(c2, 'post', `/plates/drops/${dropId}/remind`)).status,
    ).toBe(200);
    const clr = await call(c2, 'delete', `/plates/drops/${dropId}/remind`);
    expect(clr.status).toBe(200);
    expect(clr.body.data).toEqual({ reminded: false });
    expect(
      (await call(c2, 'delete', `/plates/drops/${dropId}/remind`)).status,
    ).toBe(200);
    expect(
      (await call(guest, 'post', `/plates/drops/${dropId}/remind`)).status,
    ).toBe(200);
    const rows = await reminderRows(dropId);
    expect(rows.map((r) => String(r.userId)).sort()).toEqual(
      [c1.mongoId, guest.mongoId].sort(),
    );

    // The state comes back on the drops list and the feed.
    const listed = (
      await call(c1, 'get', '/plates/drops')
    ).body.data.drops.find((d: { id: string }) => d.id === dropId);
    expect(listed).toMatchObject({ state: 'upcoming', reminded: true });
    const other = (await call(c2, 'get', '/plates/drops')).body.data.drops.find(
      (d: { id: string }) => d.id === dropId,
    );
    expect(other.reminded).toBe(false);
    const before = (await call(c1, 'get', '/plates/drops/feed')).body.data;
    expect(before.next).toEqual({
      id: dropId,
      startsAt: opensAt.toISOString(),
      endsAt: expect.any(String),
      reminded: true,
    });

    // Errors: unknown drop 404.
    expect(
      (
        await call(
          c1,
          'post',
          `/plates/drops/${new Types.ObjectId().toHexString()}/remind`,
        )
      ).status,
    ).toBe(404);

    // No push before it opens.
    const plates = h.app.get(PlatesService);
    await plates.sendDueDropReminders();
    expect(pushesFor(PLATE_DROP_REMINDER_NT, `drop:${dropId}`)).toHaveLength(0);

    // It opens: one push each for c1 and the guest, none for c2 (cleared).
    await sleepUntil(opensAt);
    await plates.sendDueDropReminders();
    await plates.sendDueDropReminders();
    const sent = pushesFor(PLATE_DROP_REMINDER_NT, `drop:${dropId}`);
    expect(sent.map((r) => r.userId).sort()).toEqual(
      [c1.mongoId, guest.mongoId].sort(),
    );
    expect(sent[0].vars).toEqual({ count: 1 }); // NT-035 "{count} numbered plates …"
    expect(sent[0].deeplink ?? null).toBeNull(); // catalog link plates/dropday
    expect((await reminderRows(dropId)).every((r) => r.sentAt)).toBe(true);

    // Open: no new reminder.
    const late = await call(c2, 'post', `/plates/drops/${dropId}/remind`);
    expect(late.status).toBe(400);
    expect(late.body).toMatchObject({ code: 'NOT_UPCOMING' });

    // Live feed: a buy shows copies left and the ticker line.
    const buy = await call(buyer, 'post', `/plates/drops/${dropId}/buy`, {
      key: plateKey,
      idempotencyKey: idem('buy'),
    });
    expect(buy.status).toBe(200);
    const name = String(
      (
        await h.connection
          .collection('users')
          .findOne({ _id: new Types.ObjectId(buyer.mongoId) })
      )?.firstName ?? '',
    );
    await call(c2, 'get', '/plates/drops/feed');
    const feed = (await call(guest, 'get', '/plates/drops/feed')).body.data;
    expect(feed.live.id).toBe(dropId);
    expect(feed.live.plates).toEqual([
      {
        key: plateKey,
        display: expect.any(String),
        copies: 5,
        sold: 1,
        left: 4,
      },
    ]);
    expect(feed.recent[0]).toEqual({
      name,
      key: plateKey,
      display: feed.live.plates[0].display,
      edition: 1,
      copies: 5,
      at: expect.any(String),
    });
    const text = JSON.stringify(feed);
    for (const u of [buyer, c1, c2]) {
      expect(text).not.toContain(u.mongoId);
      expect(text).not.toContain(u.playerId);
    }
    // Only a few test Captains read it: the count is hidden under 10 (#32).
    expect(feed.here).toBeNull();
  });

  it('Crown auction: Remind me on Upcoming, one push when it opens', async () => {
    const c1 = await captain('m20r2-auc-1');
    const c2 = await captain('m20r2-auc-2');
    const guest = await captain('m20r2-auc-guest', false);
    const plate = {
      country: pick(COUNTRIES),
      code: pick(CODES),
      number: String(1 + Math.floor(Math.random() * 9)),
    };
    keys.add(`${plate.country}:${plate.code}:${plate.number}`);
    const opensAt = new Date(Date.now() + 25_000);
    const made = await call(liveOps, 'post', '/plate-auction/admin/batch', {
      plates: [plate],
      startsAt: opensAt.toISOString(),
    });
    expect(made.status).toBe(201);
    const id = made.body.data[0].id as string;
    auctionIds.push(new Types.ObjectId(id));
    expect(made.body.data[0].status).toBe('scheduled');

    expect((await call(c1, 'post', `/plate-auction/${id}/remind`)).status).toBe(
      200,
    );
    expect((await call(c1, 'post', `/plate-auction/${id}/remind`)).status).toBe(
      200,
    );
    expect((await call(c2, 'post', `/plate-auction/${id}/remind`)).status).toBe(
      200,
    );
    const clr = await call(c2, 'delete', `/plate-auction/${id}/remind`);
    expect(clr.body.data).toEqual({ reminded: false });
    expect(
      (await call(guest, 'post', `/plate-auction/${id}/remind`)).status,
    ).toBe(200);

    const mine = (
      await call(c1, 'get', '/plate-auction/active')
    ).body.data.find((a: { id: string }) => a.id === id);
    expect(mine).toMatchObject({ status: 'scheduled', reminded: true });
    const theirs = (
      await call(c2, 'get', '/plate-auction/active')
    ).body.data.find((a: { id: string }) => a.id === id);
    expect(theirs.reminded).toBe(false);
    expect(
      (await call(c1, 'get', `/plate-auction/${id}`)).body.data.reminded,
    ).toBe(true);

    const auctions = h.app.get(PlateAuctionService);
    await auctions.sendDueAuctionReminders();
    expect(pushesFor(CROWN_AUCTION_REMINDER_NT, `auction:${id}`)).toHaveLength(
      0,
    );

    await sleepUntil(opensAt);
    await auctions.openScheduledAuctions();
    await auctions.sendDueAuctionReminders();
    await auctions.sendDueAuctionReminders();
    const sent = pushesFor(CROWN_AUCTION_REMINDER_NT, `auction:${id}`);
    expect(sent.map((r) => r.userId).sort()).toEqual(
      [c1.mongoId, guest.mongoId].sort(),
    );
    // NT-036 "{plate_number} auction is open" / "… {hours} h. Starting bid {start_rg} RG." → auction/{id}
    expect(sent[0].vars).toEqual({
      plate_number: made.body.data[0].display,
      hours: expect.any(Number),
      start_rg: Number(made.body.data[0].minBid).toLocaleString('en-US'),
      id,
    });

    // Live now: Remind me is refused.
    const late = await call(c2, 'post', `/plate-auction/${id}/remind`);
    expect(late.status).toBe(400);
    expect(late.body).toMatchObject({ code: 'NOT_UPCOMING' });
  });
});
