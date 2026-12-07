/**
 * M20 · Number plates against the development Mongo (Number Plate Economy):
 * - Find your number → buy in RC and in RG through the M17 pipeline; the
 *   price is the server quote; a second buyer is refused; no RC is credited;
 * - Plate Drop Day: ladder steps, 1 copy per player, closed after the window;
 * - Crown auctions: Max bid, the winner pays the second-highest + 1 step,
 *   the rest comes back through the ledger, anti-snipe, the VIP window
 *   (VIP stub false), guests → Sign up, permanent ownership;
 * - 2-digit: reserve 500, +50, 24 h, lead cap 3, no bids → back to the pool.
 *
 * Plates are random unused IDs; every row this suite adds is deleted.
 * Needs the M20 migration (`m20PlateLeaseCleanup`) on the DB: the old
 * `plateAssetId_1_seasonId_1` index refuses a second open auction.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m20-plates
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

jest.setTimeout(120000);

const COUNTRIES = ['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN'] as const;
const CODES = 'BCDEFGHJKLMNPRSTUVWXYZ'.split('');
const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
const digits = (n: number) =>
  String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

describe('M20 number plates (e2e)', () => {
  let h: E2eHarness;
  let wallet: WalletService;
  let liveOps: GuestSession;
  const users: GuestSession[] = [];
  const keys = new Set<string>();
  const auctionIds: Types.ObjectId[] = [];
  const dropIds: Types.ObjectId[] = [];
  const prevTx = process.env.MONGO_TRANSACTIONS;

  const call = (
    s: GuestSession,
    method: 'get' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const idem = (tag: string) =>
    `m20-e2e-${tag}-${Date.now()}-${Math.random()}`.slice(0, 80);
  const balances = async (s: GuestSession) => {
    const res = await call(s, 'get', '/wallet/balances');
    return {
      rc: res.body.data.totalRc as number,
      rg: res.body.data.totalRg as number,
    };
  };
  const credit = (s: GuestSession, currency: 'RC' | 'RG', amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency[currency],
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'm20_e2e',
      idempotencyKey: `m20-e2e:${s.mongoId}:${currency}:${amount}:${Math.random()}`,
    });
  /** A Captain; `signedUp` adds a Google link (guests cannot bid, #20). */
  const captain = async (label: string, signedUp = true) => {
    const s = await h.auth(label);
    users.push(s);
    if (signedUp) {
      await h.connection.collection('userAuthProviders').insertOne({
        userId: new Types.ObjectId(s.mongoId),
        authType: 0,
        authId: `e2e-m20-google-${s.mongoId}`,
        metaData: {},
        status: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    return s;
  };
  /** An unused Direct-buy plate (5 digits, not code A). */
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
        return { q, card: res.body.data.plate };
      }
    }
    throw new Error('no free plate found');
  };
  const rcCredits = (s: GuestSession) =>
    h.connection.collection('wallet_transactions').countDocuments({
      userId: new Types.ObjectId(s.mongoId),
      currency: 'RC',
      direction: 'CREDIT',
      referenceType: { $ne: 'm20_e2e' },
    });

  /** Release Crown auctions and open bidding to all (VIP window over). */
  const release = async (
    plates: { country: string; code: string; number: string }[],
  ) => {
    // Track the keys first: a batch that fails half way still leaves rows.
    for (const p of plates) keys.add(`${p.country}:${p.code}:${p.number}`);
    const res = await call(liveOps, 'post', '/plate-auction/admin/batch', {
      plates,
    });
    expect(res.status).toBe(201);
    const rows = res.body.data as { id: string; plateKey: string }[];
    for (const r of rows) {
      auctionIds.push(new Types.ObjectId(r.id));
      keys.add(r.plateKey);
    }
    await h.connection
      .collection('plate_auctions')
      .updateMany(
        { _id: { $in: rows.map((r) => new Types.ObjectId(r.id)) } },
        { $set: { vipUntil: new Date(Date.now() - 1000) } },
      );
    return rows;
  };
  const crownPlate = () => ({
    country: pick(COUNTRIES),
    code: pick(CODES),
    number: String(1 + Math.floor(Math.random() * 9)),
  });
  const twoDigitPlate = () => ({
    country: pick(COUNTRIES),
    code: pick(CODES),
    number: digits(2),
  });
  const bid = (
    s: GuestSession,
    id: string,
    amount: number,
    key = idem('bid'),
  ) =>
    call(s, 'post', `/plate-auction/${id}/place-bid`, {
      amount,
      idempotencyKey: key,
    });

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    wallet = h.app.get(WalletService);
    liveOps = await captain('m20-liveops', false);
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(liveOps.mongoId) },
        { $set: { role: 2 } },
      );
  }, 180000);

  afterAll(async () => {
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    const ids = users.map((u) => new Types.ObjectId(u.mongoId));
    const db = h.connection;
    try {
      // Auctions of this suite's plates whose ids never came back (a failed batch).
      const stray = await db
        .collection('plate_auctions')
        .find({ plateKey: { $in: [...keys] } }, { projection: { _id: 1 } })
        .toArray();
      for (const s of stray)
        if (!auctionIds.some((id) => id.equals(s._id))) auctionIds.push(s._id);
      await Promise.all([
        db.collection('plates').deleteMany({ key: { $in: [...keys] } }),
        db.collection('plate_segments').deleteMany({ key: { $in: [...keys] } }),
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
        ...['store_orders', 'wallet_transactions'].map((c) =>
          db.collection(c).deleteMany({ userId: { $in: ids } }),
        ),
      ]);
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  describe('Find your number (STO-23)', () => {
    it('buys in RC at the server quote; a second buyer is refused with suggestions', async () => {
      const a = await captain('m20-buyer-a');
      const b = await captain('m20-buyer-b');
      await credit(a, 'RC', 10_000);
      const { q, card } = await freePlate(a);
      expect(card.segment).toBe('direct');
      const before = await balances(a);

      const res = await call(a, 'post', '/plates/buy', {
        ...q,
        currency: 'RC',
        idempotencyKey: idem('rc'),
      });
      expect(res.status).toBe(200);
      expect(res.body.data.plate).toMatchObject({
        key: card.key,
        currency: 'RC',
        price: card.price.rc,
      });
      const after = await balances(a);
      expect(after.rc).toBe(before.rc - card.price.rc);
      expect(after.rg).toBe(before.rg);

      await credit(b, 'RC', 10_000);
      const taken = await call(b, 'post', '/plates/buy', {
        ...q,
        currency: 'RC',
        idempotencyKey: idem('rc2'),
      });
      expect(taken.status).toBe(409);
      expect(JSON.stringify(taken.body)).toContain('PLATE_TAKEN');

      const search = await call(
        b,
        'get',
        `/plates/search?country=${q.country}&code=${q.code}&number=${q.number}`,
      );
      expect(search.body.data.plate.status).toBe('taken');
      expect(search.body.data.suggestions.length).toBeGreaterThan(0);
      expect(search.body.data.suggestions.length).toBeLessThanOrEqual(3);
      expect(await rcCredits(a)).toBe(0);
    });

    it('buys in RG (RC untouched); a retry charges nothing; the plate is permanent', async () => {
      const a = await captain('m20-buyer-rg');
      await credit(a, 'RG', 1000);
      const { q, card } = await freePlate(a);
      const before = await balances(a);
      const key = idem('rg');
      const res = await call(a, 'post', '/plates/buy', {
        ...q,
        currency: 'RG',
        idempotencyKey: key,
      });
      expect(res.status).toBe(200);
      const again = await call(a, 'post', '/plates/buy', {
        ...q,
        currency: 'RG',
        idempotencyKey: key,
      });
      expect(again.body.data.replay).toBe(true);
      const after = await balances(a);
      expect(after.rg).toBe(before.rg - card.price.rg);
      expect(after.rc).toBe(before.rc);
      expect(await rcCredits(a)).toBe(0);

      const mine = await call(a, 'get', '/plates/mine');
      expect(mine.body.data.map((p: { key: string }) => p.key)).toContain(
        card.key,
      );
      const inv = await h.connection
        .collection('player-inventory')
        .findOne({ userId: new Types.ObjectId(a.mongoId) });
      const row = (inv?.ownPlateNumbers ?? []).find(
        (p: { display?: string }) => p.display === card.display,
      );
      expect(row).toBeDefined();
      expect(row.expiresAt ?? null).toBeNull();
    });

    it('the client price is never used (no price field accepted)', async () => {
      const a = await captain('m20-buyer-price');
      const { q } = await freePlate(a);
      const res = await call(a, 'post', '/plates/buy', {
        ...q,
        currency: 'RC',
        price: 1,
        idempotencyKey: idem('p'),
      });
      expect(res.status).toBe(400);
    });
  });

  describe('Plate Drop Day (STO-23b)', () => {
    it('ladder steps, 1 copy per player, closed after the window', async () => {
      const c1 = await captain('m20-drop-1');
      const c2 = await captain('m20-drop-2');
      await credit(c1, 'RC', 5000);
      await credit(c2, 'RC', 5000);
      const { q } = await freePlate(c1);
      const win = nextDropWindow(
        new Date(Date.now() + 400 * 86_400_000),
        PLATES_DEFAULTS.drop_day,
      );
      const made = await call(liveOps, 'post', '/plates/admin/drops', {
        startsAt: win.startsAt.toISOString(),
        windowHours: 2,
        plates: [
          {
            ...q,
            copies: 3,
            ladder: [
              { copies: 1, price: 100 },
              { copies: 2, price: 150 },
            ],
          },
        ],
      });
      expect(made.status).toBe(201);
      const dropId = made.body.data._id as string;
      dropIds.push(new Types.ObjectId(dropId));
      const plateKey = made.body.data.plates[0].key as string;

      // Open it now.
      await h.connection.collection('plate_drops').updateOne(
        { _id: new Types.ObjectId(dropId) },
        {
          $set: {
            startsAt: new Date(Date.now() - 60_000),
            endsAt: new Date(Date.now() + 3_600_000),
          },
        },
      );
      const r1 = await call(c1, 'post', `/plates/drops/${dropId}/buy`, {
        key: plateKey,
        idempotencyKey: idem('d1'),
      });
      expect(r1.status).toBe(200);
      expect(r1.body.data.plate).toMatchObject({
        price: 100,
        edition: 1,
        copies: 3,
      });
      const dup = await call(c1, 'post', `/plates/drops/${dropId}/buy`, {
        key: plateKey,
        idempotencyKey: idem('d1b'),
      });
      expect(dup.status).toBe(409);
      const r2 = await call(c2, 'post', `/plates/drops/${dropId}/buy`, {
        key: plateKey,
        idempotencyKey: idem('d2'),
      });
      expect(r2.body.data.plate).toMatchObject({ price: 150, edition: 2 });

      await h.connection
        .collection('plate_drops')
        .updateOne(
          { _id: new Types.ObjectId(dropId) },
          { $set: { endsAt: new Date(Date.now() - 1000) } },
        );
      const c3 = await captain('m20-drop-3');
      await credit(c3, 'RC', 5000);
      const late = await call(c3, 'post', `/plates/drops/${dropId}/buy`, {
        key: plateKey,
        idempotencyKey: idem('d3'),
      });
      expect(late.status).toBe(409);
    });
  });

  describe('Crown auctions (STO-24/25/26)', () => {
    it('Max bid: the winner pays the second-highest + 1 step; the rest comes back', async () => {
      const a = await captain('m20-bid-a');
      const b = await captain('m20-bid-b');
      await credit(a, 'RG', 5000);
      await credit(b, 'RG', 5000);
      const [auction] = await release([crownPlate()]);
      const a0 = await balances(a);
      const b0 = await balances(b);

      expect((await bid(a, auction.id, 3000)).body.data).toMatchObject({
        leading: true,
        currentHighestBid: 1000,
      });
      expect((await bid(b, auction.id, 1500)).body.data).toMatchObject({
        leading: false,
        currentHighestBid: 1600,
      });
      expect((await balances(a)).rg).toBe(a0.rg - 3000);

      const detail = await call(b, 'get', `/plate-auction/${auction.id}`);
      expect(detail.body.data.mine).toMatchObject({
        maxBid: 1500,
        state: 'outbid',
      });
      expect(
        JSON.stringify(
          (await call(b, 'get', `/plate-auction/${auction.id}/bids`)).body,
        ),
      ).not.toContain('3000');
      // Q17: own bids by isMine (names repeat), never another Captain's id
      const feedB = (await call(b, 'get', `/plate-auction/${auction.id}/bids`))
        .body.data as { isMine: boolean }[];
      expect(feedB.filter((r) => r.isMine)).toHaveLength(1);
      expect(JSON.stringify(feedB)).not.toContain(a.mongoId);
      expect(detail.body.data.crownKind).toEqual(expect.any(String));

      const closed = await call(
        liveOps,
        'post',
        `/plate-auction/admin/${auction.id}/close`,
      );
      expect(closed.status).toBe(200);
      expect(closed.body.data).toMatchObject({
        status: 'closed',
        finalPrice: 1600,
        reserveMet: true,
      });
      expect((await balances(a)).rg).toBe(a0.rg - 1600);
      expect((await balances(b)).rg).toBe(b0.rg);

      const owner = await h.connection
        .collection('plates')
        .findOne({ key: auction.plateKey });
      expect(String(owner?.ownerId)).toBe(a.mongoId);
      expect(owner).toMatchObject({
        segment: 'crown',
        currency: 'RG',
        price: 1600,
      });
      const mine = (await call(a, 'get', '/plate-auction/bids/my')).body.data;
      expect(
        mine.find(
          (m: { auction: { id: string } }) => m.auction.id === auction.id,
        )?.state,
      ).toBe('won');

      // Q19: the win popup shows once per Captain on any device (win_seen_at)
      const won = () =>
        call(a, 'get', '/plate-auction/bids/my').then(
          (r) =>
            r.body.data.find(
              (m: { auction: { id: string } }) => m.auction.id === auction.id,
            ) as { winSeen: boolean },
        );
      expect((await won()).winSeen).toBe(false);
      const seen = await call(
        a,
        'post',
        `/plate-auction/${auction.id}/win-seen`,
      );
      expect(seen.status).toBe(200);
      expect((await won()).winSeen).toBe(true);
      expect(
        (await call(a, 'post', `/plate-auction/${auction.id}/win-seen`)).status,
      ).toBe(200);
      expect(
        (await call(b, 'post', `/plate-auction/${auction.id}/win-seen`)).status,
      ).toBe(400);
    });

    it('anti-snipe: a bid in the last 2 minutes adds 2 minutes', async () => {
      const a = await captain('m20-snipe');
      await credit(a, 'RG', 2000);
      const [auction] = await release([crownPlate()]);
      const end = new Date(Date.now() + 60_000);
      await h.connection
        .collection('plate_auctions')
        .updateOne(
          { _id: new Types.ObjectId(auction.id) },
          { $set: { endsAt: end } },
        );
      const res = await bid(a, auction.id, 1000);
      expect(res.body.data.antiSnipeApplied).toBe(true);
      expect(new Date(res.body.data.endsAt).getTime()).toBe(
        end.getTime() + 120_000,
      );
      await call(liveOps, 'post', `/plate-auction/admin/${auction.id}/cancel`);
    });

    it('VIP window: non-members wait; guests are sent to Sign up', async () => {
      const a = await captain('m20-vip');
      const g = await captain('m20-guest', false);
      await credit(a, 'RG', 2000);
      const [auction] = await release([crownPlate()]);
      await h.connection
        .collection('plate_auctions')
        .updateOne(
          { _id: new Types.ObjectId(auction.id) },
          { $set: { vipUntil: new Date(Date.now() + 3_600_000) } },
        );
      const vip = await bid(a, auction.id, 1000);
      expect(vip.status).toBe(403);
      expect(JSON.stringify(vip.body)).toContain('VIP_WINDOW');
      const guest = await bid(g, auction.id, 1000);
      expect(guest.status).toBe(403);
      expect(JSON.stringify(guest.body)).toContain('guest_must_link');
      await call(liveOps, 'post', `/plate-auction/admin/${auction.id}/cancel`);
    });

    it('2-digit: reserve 500, +50, 24 h; lead cap 3; no bids → back to the pool', async () => {
      const a = await captain('m20-two');
      await credit(a, 'RG', 5000);
      const plates: ReturnType<typeof twoDigitPlate>[] = [];
      while (plates.length < 4) {
        const p = twoDigitPlate();
        if (
          !plates.some(
            (x) =>
              x.country === p.country &&
              x.code === p.code &&
              x.number === p.number,
          )
        )
          plates.push(p);
      }
      const rows = await release(plates);
      const first = (await call(a, 'get', `/plate-auction/${rows[0].id}`)).body
        .data;
      expect(first).toMatchObject({
        kind: 'two_digit',
        minBid: 500,
        bidIncrement: 50,
      });
      expect(
        new Date(first.endsAt).getTime() - new Date(first.startsAt).getTime(),
      ).toBe(24 * 3_600_000);

      expect((await bid(a, rows[0].id, 525)).status).toBe(400);
      for (const r of rows.slice(0, 3))
        expect((await bid(a, r.id, 500)).status).toBe(200);
      const fourth = await bid(a, rows[3].id, 500);
      expect(fourth.status).toBe(409);
      expect(JSON.stringify(fourth.body)).toContain('LEAD_CAP');

      const closed = await call(
        liveOps,
        'post',
        `/plate-auction/admin/${rows[3].id}/close`,
      );
      expect(closed.body.data).toMatchObject({
        status: 'closed',
        reserveMet: false,
        closeReason: 'reserve_not_met',
      });
      const p = plates[3];
      const again = await call(
        a,
        'get',
        `/plates/search?country=${p.country}&code=${p.code}&number=${p.number}`,
      );
      expect(again.body.data.plate.status).toBe('crown');
      for (const r of rows.slice(0, 3))
        await call(liveOps, 'post', `/plate-auction/admin/${r.id}/cancel`);
    });
  });
});
