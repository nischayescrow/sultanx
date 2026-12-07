/**
 * M22 Economy UX against the development Mongo:
 * - ECO-02 payday (Maulik §47): on a fake-clock Monday the statement shows
 *   last week, the payday dot is on and NT-033 goes out for a Captain who
 *   earned RC last week; opening ECO-02a clears the dot (the seen mark with
 *   `openedAt`); a 0-RC week gives no dot and no NT-033. Live Events is its
 *   own row (Ashish M22 Q2).
 * - ECO-04/05 Wishlist (Maulik §47 / Ashish M22 Q1): days away =
 *   ceil(RC to go ÷ rate); BF13 (Tycoon #9, Maulik §54): the rate is the
 *   Captain's own 7-day average once the account is 7 days old, else
 *   economy.regular_rc_per_day; once the price is covered the
 *   daily check sends ONE NT-012 and the ECO-05e card comes back from
 *   GET /store/wishlist/notice until it is dismissed; a second check sends
 *   nothing. On sale (Ashish Q6): an RG discount → the ECO-05g card.
 * - NT-012 timing (Maulik §49): the scheduler runs the check at each
 *   Captain's own 19:30 local (Riyadh / London), max one wishlist push a
 *   week, and a push in quiet hours is deferred to 09:00 local. Fake days in
 *   November 2025; the scheduler only sees this suite's Captains.
 *
 * The fake week is March 2025 (no live rows that old). NT-033 is captured at
 * `NotifSendService.sendMany` (nothing is checked or sent for anyone);
 * NT-012 at `NotifSendService.enqueue` (the trigger's catalog check runs for
 * real; nothing is queued; the quiet-hours case runs the real send policy
 * once and its deferred re-queue is captured too). Every row this suite adds
 * is deleted, plus its `nt012:2025-11-*` scheduler marks.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m22-economy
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
import { ClockService } from '../src/modules/clock/clock.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import {
  NotifSendService,
  type SendRequest,
} from '../src/modules/notif/notif-send.service';
import { NotifSchedulerService } from '../src/modules/notif/notif-scheduler.service';
import { NotifProfileRepository } from '../src/modules/notif/repositories/notif-profile.repository';
import { SendOutcome } from '../src/modules/notif/types/notif.types';
import { StoreContextService } from '../src/modules/store/front/store-context.service';
import { WishlistNoticeService } from '../src/modules/store/front/wishlist-notice.service';
import {
  STORE_ITEMS,
  saleBlock,
} from '../src/modules/store/front/store-items';
import { salePrice } from '../src/modules/store/front/discount';

jest.setTimeout(180000);

/** Week of Mon 2025-03-03 (Riyadh); payday Mon 2025-03-10, 11:00 Riyadh. */
const LAST_WEEK = '2025-03-03';
const MID_LAST_WEEK = new Date('2025-03-05T09:00:00.000Z');
const PAYDAY = new Date('2025-03-10T08:00:00.000Z');
const JOINED = new Date('2025-02-20T09:00:00.000Z');

describe('M22 Economy UX · payday + wishlist notice (e2e)', () => {
  let h: E2eHarness;
  let wallet: WalletService;
  let clock: ClockService;
  let batched: SendRequest[];
  let enqueued: SendRequest[];
  let realSendMany: NotifSendService['sendMany'];
  const users: GuestSession[] = [];
  const prevTx = process.env.MONGO_TRANSACTIONS;

  const call = (
    s: GuestSession | null,
    method: 'get' | 'post' | 'put',
    url: string,
  ) => {
    const r = request(h.server)[method](url);
    if (s) r.set(h.authHeader(s.accessToken));
    return r;
  };
  const uid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const credit = (s: GuestSession, amount: number, source: WalletSource) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency.RC,
      amount,
      source,
      referenceType: 'm22_e2e',
      idempotencyKey: `m22-e2e:${s.mongoId}:${source}:${amount}:${Math.random()}`,
    });
  /** A Captain who joined before the fake week and opened the app since. */
  const captain = async (label: string) => {
    const s = await h.auth(label);
    users.push(s);
    await h.connection
      .collection('users')
      .updateOne({ _id: uid(s) }, { $set: { createdAt: JOINED } });
    await h.connection.collection('gameOpenLog').insertOne({
      userId: uid(s),
      lastOpenedAt: new Date(PAYDAY.getTime() - 24 * 60 * 60 * 1000),
    });
    return s;
  };
  const atPayday = () => jest.spyOn(clock, 'now').mockReturnValue(PAYDAY);

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    wallet = h.app.get(WalletService);
    clock = h.app.get(ClockService);
    const send = h.app.get(NotifSendService);
    realSendMany = send.sendMany.bind(send);
    batched = [];
    enqueued = [];
    jest.spyOn(send, 'sendMany').mockImplementation(async (reqs) => {
      batched.push(...reqs);
      return [];
    });
    jest.spyOn(send, 'enqueue').mockImplementation(async (req) => {
      enqueued.push(req);
    });
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    const ids = users.map(uid);
    const db = h.connection;
    try {
      await Promise.all([
        ...[
          'wallet_transactions',
          'daily_counters',
          'gameOpenLog',
          'weekly_income_seen',
          'wishlist_notices',
          'store_players',
          'notif_send_log',
          'userAuthProviders',
          'notif_profiles',
        ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
        db
          .collection('notif_sched_marks')
          .deleteMany({ key: { $regex: `^nt033:${LAST_WEEK}:` } }),
        db
          .collection('notif_sched_marks')
          .deleteMany({ key: { $regex: '^nt012:2025-11-' } }),
      ]);
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  afterEach(() => {
    jest.mocked(clock.now).mockRestore?.();
  });

  it('routes need a Captain: 401 without a token', async () => {
    for (const [m, url] of [
      ['get', '/wallet/weekly-income'],
      ['post', '/wallet/weekly-income/seen'],
      ['get', '/store/wishlist/notice'],
      ['post', '/store/wishlist/notice/dismiss'],
    ] as const)
      expect((await call(null, m, url)).status).toBe(401);
  });

  it('payday Monday: last week on the statement, the dot on, NT-033; opening ECO-02a clears the dot', async () => {
    const a = await captain('m22-earner');
    await credit(a, 945, WalletSource.MATCH);
    await credit(a, 250, WalletSource.LIVE_EVENT);
    await h.connection
      .collection('wallet_transactions')
      .updateMany({ userId: uid(a) }, { $set: { createdAt: MID_LAST_WEEK } });
    await h.connection.collection('daily_counters').insertOne({
      userId: uid(a),
      key: 'rc_earned',
      dayKey: '2025-03-05',
      count: 1195,
    });

    atPayday();
    await h.app.get(NotifSchedulerService).payday();
    const pushes = batched.filter((r) => r.userId === a.mongoId);
    expect(pushes).toEqual([
      expect.objectContaining({
        nt: 'NT-033',
        triggerRef: `payday:${LAST_WEEK}`,
        vars: { rc_week: 1195 },
      }),
    ]);

    const st = await call(a, 'get', '/wallet/weekly-income');
    expect(st.status).toBe(200);
    expect(st.body.data.payday_unread).toBe(true);
    expect(st.body.data.last_week).toEqual({ total: 1195 });
    expect(st.body.data.this_week.total).toBe(0);
    // Live Events shows only in a week with event RC: none this week
    expect(
      st.body.data.sources.map((s: { id: string }) => s.id),
    ).not.toContain('live_events');
    const lastBars = st.body.data.weeks.find(
      (w: { week_key: string }) => w.week_key === LAST_WEEK,
    );
    expect(lastBars).toEqual({ week_key: LAST_WEEK, total: 1195 });

    const seen = await call(a, 'post', '/wallet/weekly-income/seen');
    expect(seen.status).toBe(200);
    const mark = await h.connection
      .collection('weekly_income_seen')
      .findOne({ userId: uid(a) });
    expect(mark?.weekKey).toBe('2025-03-10');
    expect(mark?.openedAt).toEqual(PAYDAY);
    const again = await call(a, 'get', '/wallet/weekly-income');
    expect(again.body.data.payday_unread).toBe(false);
  });

  it('a week with event RC: Live Events is its own row, not under Daily Bonus', async () => {
    const c = await captain('m22-events');
    await credit(c, 350, WalletSource.DAILY_BONUS);
    await credit(c, 250, WalletSource.LIVE_EVENT);
    const st = await call(c, 'get', '/wallet/weekly-income');
    expect(st.status).toBe(200);
    const rc = Object.fromEntries(
      st.body.data.sources.map((s: { id: string; rc: number }) => [s.id, s.rc]),
    );
    expect(rc.daily_bonus).toBe(350);
    expect(rc.live_events).toBe(250);
    expect(st.body.data.this_week.total).toBe(600);
  });

  it('a 0-RC week: no payday dot, no NT-033', async () => {
    const b = await captain('m22-idle');
    atPayday();
    await h.app.get(NotifSchedulerService).payday();
    expect(batched.filter((r) => r.userId === b.mongoId)).toEqual([]);
    const st = await call(b, 'get', '/wallet/weekly-income');
    expect(st.status).toBe(200);
    expect(st.body.data.payday_unread).toBe(false);
  });

  it('wishlist: days away at the Regular Captain rate; affordable → one NT-012 + the ECO-05e card until dismissed', async () => {
    const ctx = await h.app.get(StoreContextService).context();
    const resting = new Set(ctx.resting.keys());
    const block = (code: string) =>
      saleBlock(code, ctx.rel, ctx.now, resting, ctx.redropCodes);
    const rcItems = STORE_ITEMS.filter(
      (i) => i.priceRc !== null && i.priceRc > 400,
    );
    // Prefer an item on sale today. The dev store calendar may have nothing
    // released yet: then any RC item that isn't resting / ended, and the
    // daily check is told it is on sale (the job's own sellable rule is
    // unit-tested in wishlist-notice.spec.ts).
    const onSale = rcItems.find((i) => block(i.code) === null);
    const item =
      onSale ?? rcItems.find((i) => block(i.code) === 'NOT_RELEASED');
    expect(item).toBeDefined();
    const sellable = (code: string) =>
      onSale ? block(code) === null : code === item!.code;
    const price = item!.priceRc!;
    const economy = await h.app.get(RemoteConfigService).get('economy');
    const perDay = economy.regular_rc_per_day;

    const w = await captain('m22-wisher');
    expect((await call(w, 'put', `/store/wishlist/${item!.code}`)).status).toBe(200);
    const away = await call(w, 'get', '/store/wishlist');
    expect(away.status).toBe(200);
    expect(away.body.income).toEqual({ per_day: perDay, basis: 'regular' });
    const row = away.body.data.find(
      (c: { itemCode: string }) => c.itemCode === item!.code,
    );
    const bal = away.body.balance.rc as number;
    if (bal < price)
      expect(row.wish).toMatchObject({
        state: 'away',
        to_go: price - bal,
        eta_days: Math.ceil((price - bal) / perDay),
      });

    await credit(w, price + 100, WalletSource.ADMIN);
    const notices = h.app.get(WishlistNoticeService);
    const stateOf = (code: string) => ({
      sellable: sellable(code),
      redropId:
        ctx.redrop && ctx.redropCodes.has(code) ? ctx.redrop.redrop.id : null,
    });
    expect(await notices.checkOne(w.mongoId, new Date(), stateOf)).toBe(true);
    const sent = enqueued.filter((r) => r.userId === w.mongoId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      nt: 'NT-012',
      triggerRef: `wish:afford:${item!.code}`,
    });

    const card = await call(w, 'get', '/store/wishlist/notice');
    expect(card.status).toBe(200);
    expect(card.body.data).toMatchObject({
      kind: 'afford',
      item_code: item!.code,
      price,
      progress: 100,
      eta_days: 0,
      basis: 'regular', // a new Captain: under 7 days of history (Ashish BF13 Q2)
    });
    expect(card.body.data.have).toBeGreaterThanOrEqual(price);

    // once per cause and max one a week: a second check sends nothing
    expect(await notices.checkOne(w.mongoId, new Date(), stateOf)).toBe(false);
    expect(enqueued.filter((r) => r.userId === w.mongoId)).toHaveLength(1);

    const off = await call(w, 'post', '/store/wishlist/notice/dismiss');
    expect(off.status).toBe(200);
    expect(off.body.data).toEqual({ dismissed: true });
    expect((await call(w, 'get', '/store/wishlist/notice')).body.data).toBeNull();

    // take it off again so the item's wishlist count is back where it was
    const del = await request(h.server)
      .delete(`/store/wishlist/${item!.code}`)
      .set(h.authHeader(w.accessToken));
    expect(del.status).toBe(200);
  });

  it('BF13 ETA (Tycoon #9, Maulik §54): own 7-day average after 7 days of history, else regular_rc_per_day', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const economy = await h.app.get(RemoteConfigService).get('economy');
    const perDay = economy.regular_rc_per_day;
    const item = [...STORE_ITEMS]
      .filter((i) => i.priceRc !== null)
      .sort((a, b) => b.priceRc! - a.priceRc!)[0];
    const s = await h.auth('m22-eta');
    users.push(s);
    expect((await call(s, 'put', `/store/wishlist/${item.code}`)).status).toBe(
      200,
    );

    // income earned 2 and 5 days ago (counted), 9 days ago (outside the
    // window) and today (today is not a full day yet)
    const at = async (daysAgo: number, amount: number) => {
      const r = await credit(s, amount, WalletSource.DAILY_BONUS);
      expect(r).toBeDefined();
      const last = await h.connection
        .collection('wallet_transactions')
        .find({ userId: uid(s), currency: 'RC', direction: 'CREDIT' })
        .sort({ _id: -1 })
        .limit(1)
        .next();
      await h.connection
        .collection('wallet_transactions')
        .updateOne(
          { _id: last!._id },
          {
            $set: {
              createdAt: new Date(
                clock.startOfDay().getTime() -
                  daysAgo * DAY +
                  12 * 60 * 60 * 1000,
              ),
            },
          },
        );
      return last!.amount as number;
    };
    const inWindow = (await at(1, 1_500)) + (await at(4, 1_300));
    await at(8, 5_000);
    await at(0, 7_000);

    // joined today: under 7 days of history → the Regular Captain rate (ECO-04c)
    const fresh = await call(s, 'get', '/store/wishlist');
    expect(fresh.status).toBe(200);
    expect(fresh.body.income).toEqual({ per_day: perDay, basis: 'regular' });

    // joined 6 days ago: still the regular rate
    const joined = async (daysAgo: number) =>
      h.connection
        .collection('users')
        .updateOne(
          { _id: uid(s) },
          {
            $set: {
              createdAt: new Date(
                clock.startOfDay().getTime() - daysAgo * DAY + 60 * 60 * 1000,
              ),
            },
          },
        );
    await joined(6);
    expect((await call(s, 'get', '/store/wishlist')).body.income).toEqual({
      per_day: perDay,
      basis: 'regular',
    });

    // joined 10 days ago: the own average over the last 7 full days (ECO-04a)
    await joined(10);
    const own = await call(s, 'get', '/store/wishlist');
    const avg = Math.floor(inWindow / 7);
    expect(own.body.income).toEqual({ per_day: avg, basis: 'own' });
    const row = own.body.data.find(
      (c: { itemCode: string }) => c.itemCode === item.code,
    );
    const bal = own.body.balance.rc as number;
    if (bal < item.priceRc!)
      expect(row.wish).toMatchObject({
        state: 'away',
        eta_days: Math.ceil((item.priceRc! - bal) / avg),
      });

    const del = await request(h.server)
      .delete(`/store/wishlist/${item.code}`)
      .set(h.authHeader(s.accessToken));
    expect(del.status).toBe(200);
  });

  it('on sale (Ashish Q6): a discount on the RG price → one NT-012 + the ECO-05g card, no bar, once per discount', async () => {
    const item = STORE_ITEMS.find(
      (i) => i.priceRc !== null && i.priceRg !== null && i.priceRg >= 100,
    );
    expect(item).toBeDefined();
    const rg = item!.priceRg!;
    const s = await captain('m22-sale');
    expect((await call(s, 'put', `/store/wishlist/${item!.code}`)).status).toBe(200);

    const now = new Date();
    const deal = {
      id: 'DSC-001:m22-e2e',
      pct: 20,
      endsAt: new Date(now.getTime() + 2 * 60 * 60 * 1000),
    };
    const stateOf = (code: string) => ({
      sellable: code === item!.code,
      redropId: null,
      deal: code === item!.code ? deal : null,
    });
    const notices = h.app.get(WishlistNoticeService);
    expect(await notices.checkOne(s.mongoId, now, stateOf)).toBe(true);
    const sale = salePrice(rg, 20);
    const sent = enqueued.filter((r) => r.userId === s.mongoId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      nt: 'NT-012',
      triggerRef: `wish:sale:${item!.code}:${deal.id}`,
      vars: { pct: 20, sale_rg: sale, rg },
    });

    const card = await call(s, 'get', '/store/wishlist/notice');
    expect(card.status).toBe(200);
    expect(card.body.data).toMatchObject({
      kind: 'sale',
      item_code: item!.code,
      price: sale,
      was: rg,
      pct: 20,
      progress: 0,
      eta_days: 0,
      expires_at: deal.endsAt.toISOString(),
    });

    // once per discount: the same deal again sends nothing
    expect(await notices.checkOne(s.mongoId, now, stateOf)).toBe(false);
    expect(enqueued.filter((r) => r.userId === s.mongoId)).toHaveLength(1);

    expect((await call(s, 'post', '/store/wishlist/notice/dismiss')).status).toBe(200);
    const del = await request(h.server)
      .delete(`/store/wishlist/${item!.code}`)
      .set(h.authHeader(s.accessToken));
    expect(del.status).toBe(200);
  });

  it("NT-012 at each Captain's own 19:30 (Riyadh, London); one wishlist push a week; quiet hours defer it", async () => {
    const [item, item2] = STORE_ITEMS.filter(
      (i) => i.priceRc !== null && i.priceRc > 400,
    );
    expect(item2).toBeDefined();
    const need = item.priceRc! + item2.priceRc! + 100;
    const profiles = h.app.get(NotifProfileRepository);
    const riyadh = await captain('m22-riyadh');
    const london = await captain('m22-london');
    for (const [s, tz] of [
      [riyadh, 'Asia/Riyadh'],
      [london, 'Europe/London'],
    ] as const) {
      await profiles.patch(s.mongoId, { tzName: tz }, new Date());
      expect((await call(s, 'put', `/store/wishlist/${item.code}`)).status).toBe(200);
      await credit(s, need, WalletSource.ADMIN);
    }

    // The scheduler sees only these two Captains; both items count as on sale.
    const ours = [riyadh.mongoId, london.mongoId].sort();
    const notices = h.app.get(WishlistNoticeService);
    jest
      .spyOn(notices, 'page')
      .mockImplementation(async (after) => (after ? [] : ours));
    jest.spyOn(notices, 'restockId').mockResolvedValue(null);
    jest.spyOn(notices, 'stateFor').mockReturnValue((code) => ({
      sellable: code === item.code || code === item2.code,
      redropId: null,
      deal: null,
    }));
    const check = jest.spyOn(notices, 'check');
    let t = new Date('2025-11-11T16:20:00.000Z'); // 19:20 Riyadh
    jest.spyOn(clock, 'now').mockImplementation(() => t);
    const scheduler = h.app.get(NotifSchedulerService);
    const pushes = (s: GuestSession) =>
      enqueued.filter((r) => r.userId === s.mongoId && r.nt === 'NT-012');

    await scheduler.wishlist();
    expect(check).not.toHaveBeenCalled();

    t = new Date('2025-11-11T16:35:00.000Z'); // 19:35 Riyadh, 16:35 London
    await scheduler.wishlist();
    expect(pushes(riyadh)).toHaveLength(1);
    expect(pushes(riyadh)[0].triggerRef).toBe(`wish:afford:${item.code}`);
    expect(pushes(london)).toHaveLength(0);

    t = new Date('2025-11-11T19:35:00.000Z'); // 19:35 London (GMT)
    await scheduler.wishlist();
    expect(pushes(london)).toHaveLength(1);
    expect(pushes(riyadh)).toHaveLength(1);

    // Next day: a second affordable wish, the check runs at 19:30 again,
    // but the week already had its wishlist push.
    expect((await call(riyadh, 'put', `/store/wishlist/${item2.code}`)).status).toBe(200);
    t = new Date('2025-11-12T16:35:00.000Z');
    check.mockClear();
    await scheduler.wishlist();
    expect(check).toHaveBeenCalledWith([riyadh.mongoId], 'daily');
    expect(pushes(riyadh)).toHaveLength(1);

    // Quiet hours (02:00 Riyadh): the real send policy defers it to 09:00 local.
    t = new Date('2025-11-12T23:00:00.000Z');
    const req = pushes(riyadh)[0];
    const [res] = await realSendMany([req]);
    expect(res.outcome).toBe(SendOutcome.DEFERRED);
    const log = await h.connection
      .collection('notif_send_log')
      .findOne({ userId: uid(riyadh), nt: 'NT-012', outcome: SendOutcome.DEFERRED });
    expect(log?.deferredUntil?.toISOString()).toBe('2025-11-13T06:00:00.000Z');
    expect(pushes(riyadh)).toHaveLength(2); // the deferred re-queue (captured)

    for (const [s, code] of [
      [riyadh, item.code],
      [riyadh, item2.code],
      [london, item.code],
    ] as const) {
      const del = await request(h.server)
        .delete(`/store/wishlist/${code}`)
        .set(h.authHeader(s.accessToken));
      expect(del.status).toBe(200);
    }
  });
});
