/**
 * M24 · Live Events + Lobby Config runtime (Live Events; Lobby Config;
 * Discount Engine Bundles; Module_Plan § M24) against the development Mongo.
 * The `live_events` key is NOT written to the shared dev DB: the service's
 * config read and both event / pass clocks are stubbed to a fixture schedule
 * in Jan 2027, the S1 pass month. S1's tiers still hold unmapped `S1-…`
 * placeholders, so the run opts in with BATTLE_PASS_ALLOW_PLACEHOLDERS=true
 * (BF30 guard) to keep a live pass for the event-mission BPXP.
 * - the Events list (live first, server_now, the LXP Boost banner);
 * - config rules: a 2nd cultural event live at once is rejected;
 * - login calendar: Day 1 100 RC and Day 4 150 RC once each, a 2nd claim the
 *   same day is a no-op, Day 7 Rare into the M15 inventory;
 * - LXP Boost weekend: 2× LXP only; with a Daily Reward boost the higher
 *   applies, never the product; RC grants are untouched;
 * - event missions: settled matches move them, completion puts BPXP on the
 *   active pass once;
 * - LIV-05 Event Set: guest must link (buy), dev-only grant delivers the
 *   missing items once; §34 through the real M17 pipeline (transactions on):
 *   `store.bundles_enabled` off = no card, no sale (BUNDLES_PAUSED); on = one
 *   RG debit + the items + the order, a same-key replay charges nothing, a
 *   2nd buy in the event is refused, short of RG is refused by M17; a partly
 *   owned set is shown disabled and not sold.
 * `store.bundles_enabled` is read through a config stub (never written).
 * - M26 §65 M7: a `live_events` draft or validate whose window crosses a
 *   season reset is refused by the server (409 + boundary date); refusal
 *   only, nothing is stored (its audit rows are removed).
 * Throwaway guests (`pc2_m24-*`) and their rows are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m24-live-events
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { LiveEventsService } from '../src/modules/live-events/live-events.service';
import { BattlePassService } from '../src/modules/battle-pass/battle-pass.service';
import { LxpBoostService } from '../src/modules/lxp-boost/lxp-boost.service';
import { LxpBoostSource } from '../src/modules/lxp-boost/types/lxp-boost.types';
import { PlayerInventoryService } from '../src/modules/player-inventory/player-inventory.service';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { catalogItem } from '../src/modules/catalog/catalog.data';
import { MissionMode } from '../src/modules/mission/types/mission.type';
import { liveEventsSchema } from '../src/modules/config/keys/live-events.schema';
import { LedgerAsset } from '../src/modules/wallet/types/wallet.type';
import {
  fixtureConfig,
  fixtureEvent,
} from '../src/modules/live-events/live-events.fixtures';
import type {
  CalendarClaimResult,
  LiveEventDetailView,
  LiveEventsListView,
} from '../src/modules/live-events/types/live-events.types';
import type { LiveEventPurchasePort } from '../src/modules/live-events/live-events-purchase.port';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { UserRole } from '../src/modules/user/schemas/user.schema';
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { signUp } from './utils/sign-up';

// A new guest's legacy starter loadout owns rims 0-10, decals 0-4 and exhausts 0-5:
// the set uses priced decals above that range so the full-set price shows.
const E2E_SET_ITEMS = ['DEC-036', 'DEC-006', 'DEC-037'];
/** 2027-01-12 12:00 Asia/Riyadh (S1 pass month). Day n = this + (n-1) days. */
const DAY1 = new Date('2027-01-12T09:00:00Z');
const dayAt = (n: number) => new Date(DAY1.getTime() + (n - 1) * 86_400_000);

const CONFIG = fixtureConfig(
  [
    fixtureEvent({
      id: 'm24_cultural',
      starts_at: '2027-01-11T21:00:00.000Z',
      ends_at: '2027-01-20T21:00:00.000Z',
    }),
    fixtureEvent({
      id: 'm24_boost',
      template: 'lxp_boost',
      starts_at: '2027-01-11T21:00:00.000Z',
      ends_at: '2027-01-13T21:00:00.000Z',
    }),
    fixtureEvent({
      id: 'm24_missions',
      template: 'event_missions',
      starts_at: '2027-01-11T21:00:00.000Z',
      ends_at: '2027-01-18T21:00:00.000Z',
    }),
    fixtureEvent({
      id: 'm24_set',
      template: 'store_offer',
      starts_at: '2027-01-11T21:00:00.000Z',
      ends_at: '2027-01-15T21:00:00.000Z',
      set: { bundle_id: 'BND-001', items: E2E_SET_ITEMS },
    }),
    fixtureEvent({
      id: 'm24_later',
      template: 'event_missions',
      starts_at: '2027-01-25T21:00:00.000Z',
      ends_at: '2027-01-27T21:00:00.000Z',
    }),
  ],
  true,
);

describe('M24 Live Events (e2e)', () => {
  let h: E2eHarness;
  let captain: GuestSession;
  let events: LiveEventsService;
  let inventory: PlayerInventoryService;
  let clock: Date = DAY1;
  const spies: jest.SpyInstance[] = [];
  const prevDevGrant = process.env.LIVE_EVENTS_DEV_GRANT;
  const prevTx = process.env.MONGO_TRANSACTIONS;
  const prevPlaceholders = process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS;
  /** M17 `store.bundles_enabled` as the stubbed config answers it. */
  let bundles = true;

  const get = <T>(s: GuestSession, path: string) =>
    request(h.server)
      .get(`/live-events${path}`)
      .set(h.authHeader(s.accessToken))
      .then((res) => {
        expect(res.status).toBe(200);
        return res.body as T;
      });
  const post = (s: GuestSession, path: string, body: object = {}) =>
    request(h.server)
      .post(`/live-events${path}`)
      .set(h.authHeader(s.accessToken))
      .send(body);

  const owns = async (userId: string, code: string) => {
    const item = catalogItem(code)!;
    const doc = (await inventory.findByUserIdMongoDoc(
      userId,
    )) as unknown as Record<string, Array<{ assetId: number }> | undefined>;
    const field = FIELD_BY_TYPE.get(item.type as AssetType)!;
    return (doc[field.own] ?? []).some((a) => a.assetId === item.assetId);
  };

  const ledger = (userId: string, currency: LedgerAsset) =>
    h.connection
      .collection('wallet_transactions')
      .find({ userId: new Types.ObjectId(userId), currency })
      .toArray();

  beforeAll(async () => {
    process.env.LIVE_EVENTS_DEV_GRANT = 'true';
    process.env.MONGO_TRANSACTIONS = 'true';
    // BF30 guard: S1 (the Jan 2027 pass) still has unmapped placeholders.
    process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS = 'true';
    h = await createE2eHarness();
    events = h.app.get(LiveEventsService);
    inventory = h.app.get(PlayerInventoryService);
    const pass = h.app.get(BattlePassService);
    const config = h.app.get(RemoteConfigService);
    const real = config.get.bind(config);
    spies.push(
      jest
        .spyOn(config, 'get')
        .mockImplementation(((k: string) =>
          k === 'store'
            ? real('store').then((c) => ({ ...c, bundles_enabled: bundles }))
            : real(k as never)) as never),
      jest.spyOn(events, 'events').mockResolvedValue(CONFIG),
      jest.spyOn(events, 'now').mockImplementation(() => clock),
      jest.spyOn(pass, 'now').mockImplementation(() => clock),
    );
    captain = await h.auth('pc2_m24-captain');
  }, 180000);

  afterAll(async () => {
    spies.forEach((s) => s.mockRestore());
    if (prevDevGrant === undefined) delete process.env.LIVE_EVENTS_DEV_GRANT;
    else process.env.LIVE_EVENTS_DEV_GRANT = prevDevGrant;
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (prevPlaceholders === undefined)
      delete process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS;
    else process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS = prevPlaceholders;
    if (h && captain) {
      await h.connection
        .collection('wallet_transactions')
        .deleteMany({
          userId: new Types.ObjectId(captain.mongoId),
          currency: { $in: [LedgerAsset.BPXP, LedgerAsset.LXP] },
        })
        .catch(() => undefined);
      await h.connection
        .collection('lxp_boosts')
        .deleteMany({ userId: new Types.ObjectId(captain.mongoId) })
        .catch(() => undefined);
    }
    await closeHarness(h);
  }, 180000);

  it('LIV-01: live events first (earliest end), then upcoming; server_now; boost banner', async () => {
    clock = DAY1;
    const list = await get<LiveEventsListView>(captain, '');
    expect(list.server_now).toBe(DAY1.toISOString());
    expect(list.events.map((e) => [e.id, e.phase])).toEqual([
      ['m24_boost', 'live'],
      ['m24_set', 'live'],
      ['m24_missions', 'live'],
      ['m24_cultural', 'live'],
      ['m24_later', 'upcoming'],
    ]);
    expect(list.lxp_boost).toEqual({
      live: true,
      multiplier: 2,
      ends_at: '2027-01-13T21:00:00.000Z',
    });
    expect(
      list.events.find((e) => e.id === 'm24_cultural')?.calendar_claimable,
    ).toBe(true);
  });

  it('config: a 2nd cultural event live at the same time is rejected', () => {
    const r = liveEventsSchema.safeParse({
      event_sets_enabled: false,
      events: [
        fixtureEvent({ id: 'c1' }),
        fixtureEvent({
          id: 'c2',
          starts_at: '2027-01-15T00:00:00.000Z',
          ends_at: '2027-01-25T00:00:00.000Z',
        }),
      ],
    });
    expect(r.success).toBe(false);
  });

  it('LIV-02: Day 1 100 RC once, 2nd claim the same day a no-op; Day 4 150 RC; Day 7 Rare into inventory', async () => {
    clock = dayAt(1);
    const d1 = (await post(captain, '/m24_cultural/calendar/claim'))
      .body as CalendarClaimResult;
    expect(d1).toMatchObject({ claimed: true, day: 1, rc: 100, item: null });
    expect(d1.event.calendar?.days[0].state).toBe('claimed_today');
    expect(d1.event.calendar?.days[1].state).toBe('tomorrow');

    const again = await post(captain, '/m24_cultural/calendar/claim');
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ claimed: false, day: null, rc: 0 });

    for (let n = 2; n <= 7; n++) {
      clock = dayAt(n);
      const res = (await post(captain, '/m24_cultural/calendar/claim'))
        .body as CalendarClaimResult;
      expect(res.claimed).toBe(true);
      expect(res.day).toBe(n);
      expect(res.rc).toBe(n === 4 ? 150 : 0);
    }
    expect(await owns(captain.mongoId, 'DEC-004')).toBe(true);
    expect(catalogItem('DEC-004')?.rarity).toBe('rare');

    // all 7 claimed: a no-op
    const done = await post(captain, '/m24_cultural/calendar/claim');
    expect(done.body).toMatchObject({ claimed: false });

    const rc = (await ledger(captain.mongoId, LedgerAsset.RC)).filter(
      (r) => r.source === 'live_event',
    );
    expect(rc.map((r) => r.amount).sort()).toEqual([100, 150]);

    // a Captain who first opens the event on day 3: Day 3 pays, days 1-2 are missed
    const late = await h.auth('pc2_m24-late');
    clock = dayAt(3);
    const l3 = (await post(late, '/m24_cultural/calendar/claim'))
      .body as CalendarClaimResult;
    expect(l3).toMatchObject({ claimed: true, day: 3, rc: 0 });
    expect(l3.item?.code).toBe('DEC-002');
    expect(l3.event.calendar?.days.map((d) => d.state)).toEqual([
      'missed',
      'missed',
      'claimed_today',
      'tomorrow',
      'locked',
      'locked',
      'locked',
    ]);
  });

  it('LIV-04: LXP Boost weekend 2× LXP only; with a Daily boost the higher applies, never the product', async () => {
    clock = dayAt(1);
    const boosts = h.app.get(LxpBoostService);
    const event = await events.lxpMultiplierAt(clock);
    expect(event).toBe(2);
    expect(await boosts.multiplierFor(captain.mongoId, clock, event)).toBe(2);

    await boosts.grant({
      userId: captain.mongoId,
      source: LxpBoostSource.DAILY_REWARD,
      sourceRef: `pc2_m24:${captain.mongoId}:daily`,
      multiplier: 1.5,
      startsAt: new Date(clock.getTime() - 60_000),
      durationS: 3600,
    });
    expect(await boosts.multiplierFor(captain.mongoId, clock, event)).toBe(2);

    // after the weekend: only the Daily boost (if still running) or 1
    clock = dayAt(3);
    expect(await events.lxpMultiplierAt(clock)).toBeNull();
  });

  it('event missions: settled wins move them; completion puts BPXP on the active pass once', async () => {
    clock = dayAt(2);
    const win = {
      userId: captain.mongoId,
      mode: MissionMode.DRIFT_DUEL,
      position: 1,
      finished: true,
      isDraw: false,
      isTop2: true,
      playSeconds: 180,
      driftScore: 5000,
      topSpeed: 120,
      highestSingleDriftScore: 900,
      at: clock,
    };
    const first = await events.applyMatch(win);
    expect(first).toEqual([
      expect.objectContaining({
        event_id: 'm24_missions',
        mission_id: 'win_two',
        before: 0,
        after: 1,
        target: 2,
        completed: false,
        bpxp: null,
      }),
    ]);
    const second = await events.applyMatch(win);
    expect(second[0]).toMatchObject({ after: 2, completed: true, bpxp: 100 });
    // completed: no further change, no second BPXP
    expect(await events.applyMatch(win)).toEqual([]);
    // a Custom Room (no mission mode) never counts
    expect(await events.applyMatch({ ...win, mode: null })).toEqual([]);

    const bpxp = await ledger(captain.mongoId, LedgerAsset.BPXP);
    expect(bpxp.reduce((s, r) => s + (r.amount as number), 0)).toBe(100);

    const detail = await get<LiveEventDetailView>(captain, '/m24_missions');
    expect(detail.missions[0]).toMatchObject({ count: 2, completed: true });
    expect(detail.missions_done).toBe(1);
  });

  it('LIV-05: guest must link to buy; dev-only grant delivers the missing items once', async () => {
    clock = dayAt(2);
    const detail = await get<LiveEventDetailView>(captain, '/m24_set');

    expect(detail.set).toMatchObject({
      bundle_id: 'BND-001',
      bought: false,
      account_linked: false,
    });
    expect(detail.set?.price).toMatchObject({
      hidden: false,
      kind: 'full',
      // 250 + 900 + 900 = 2,050; 25% off = 1,537.5, rounded down to 10
      was_rg: 2050,
      price_rg: 1530,
    });

    const buy = await post(captain, '/m24_set/set/buy', {
      idempotencyKey: 'pc2_m24-buy-0001',
    });
    expect(buy.status).toBe(403);
    expect(buy.body.code ?? buy.body.message?.code).toBeDefined();

    const granted = await post(captain, '/m24_set/set/dev-grant');
    expect(granted.status).toBe(200);
    expect((granted.body as LiveEventDetailView).set?.bought).toBe(true);
    for (const code of E2E_SET_ITEMS) {
      expect(await owns(captain.mongoId, code)).toBe(true);
    }
    const twice = await post(captain, '/m24_set/set/dev-grant');
    expect(twice.status).toBe(409);
  });

  const port = () =>
    (events as unknown as { purchase: LiveEventPurchasePort }).purchase;
  const linkedAs = (on: boolean) =>
    jest
      .spyOn(
        events as unknown as { accountLinked: () => Promise<boolean> },
        'accountLinked',
      )
      .mockResolvedValue(on);
  const fundRg = (s: GuestSession, amount: number) =>
    h.app.get(WalletService).applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency.RG,
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'm24_e2e',
      idempotencyKey: `pc2_m24-e2e:${s.mongoId}:rg:${amount}`,
    });
  const rgRows = (s: GuestSession) => ledger(s.mongoId, LedgerAsset.RG);
  const setOrders = (s: GuestSession) =>
    h.connection
      .collection('store_orders')
      .find({ userId: new Types.ObjectId(s.mongoId), kind: 'event_set' })
      .toArray();

  it('LIV-05 §34: Bundles paused (store.bundles_enabled off) → no Event Set card, no sale', async () => {
    clock = dayAt(2);
    const buyer = await h.auth('pc2_m24-paused');
    await signUp(h.connection, buyer); // TC-827: the pipeline gate reads the provider
    await fundRg(buyer, 2000);
    const linked = linkedAs(true);
    bundles = false;
    try {
      const list = await get<LiveEventsListView>(buyer, '');
      expect(list.events.map((e) => e.id)).not.toContain('m24_set');
      const buy = await post(buyer, '/m24_set/set/buy', {
        idempotencyKey: 'pc2_m24-paused-0001',
      });
      expect(buy.status).toBe(404);
      // M17 refuses the same SKU on its own too
      await expect(
        port().spend(
          {
            userId: buyer.mongoId,
            eventId: 'm24_set',
            bundleId: 'BND-001',
            items: E2E_SET_ITEMS,
            rg: 1530,
            listRg: 2050,
            at: clock,
            sku: 'event_set:m24_set:BND-001',
            idempotencyKey: 'pc2_m24-paused-0002',
          },
          () => Promise.resolve(),
        ),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: 'BUNDLES_PAUSED' },
      });
      expect(await setOrders(buyer)).toHaveLength(0);
    } finally {
      bundles = true;
      linked.mockRestore();
    }
  });

  it('LIV-05 §34: partly owned shows disabled and is not sold', async () => {
    clock = dayAt(2);
    const buyer = await h.auth('pc2_m24-partial');
    await signUp(h.connection, buyer); // TC-827: the pipeline gate reads the provider
    const owned = jest
      .spyOn(
        events as unknown as { ownedCodes: () => Promise<Set<string>> },
        'ownedCodes',
      )
      .mockResolvedValue(new Set([E2E_SET_ITEMS[0]]));
    const linked = linkedAs(true);
    try {
      const detail = await get<LiveEventDetailView>(buyer, '/m24_set');
      expect(detail.set).toMatchObject({ partly_owned: true, bought: false });
      expect(detail.set?.price).toMatchObject({
        hidden: false,
        kind: 'complete',
      });
      const buy = await post(buyer, '/m24_set/set/buy', {
        idempotencyKey: 'pc2_m24-partial-0001',
      });
      expect(buy.status).toBe(409);
      expect(buy.body.code).toBe('set_partly_owned');
      const grant = await post(buyer, '/m24_set/set/dev-grant');
      expect(grant.status).toBe(409);
    } finally {
      owned.mockRestore();
      linked.mockRestore();
    }
  });

  it('LIV-05 §34: M17 pipeline (switch on): one RG debit + items + order; same key replays; one buy per event', async () => {
    clock = dayAt(2);
    const buyer = await h.auth('pc2_m24-buyer');
    await signUp(h.connection, buyer); // TC-827: the pipeline gate reads the provider
    await fundRg(buyer, 2000);
    const linked = linkedAs(true);
    try {
      const before = await get<LiveEventDetailView>(buyer, '/m24_set');
      expect(before.set).toMatchObject({
        bought: false,
        partly_owned: false,
        rg_balance: 2000,
      });
      expect(before.set?.price.price_rg).toBe(1530);

      const key = 'pc2_m24-buy-0002';
      const first = await post(buyer, '/m24_set/set/buy', {
        idempotencyKey: key,
      });
      expect(first.status).toBe(200);
      const after = first.body as LiveEventDetailView;
      expect(after.set?.bought).toBe(true);
      expect(after.set?.rg_balance).toBe(470);
      for (const code of E2E_SET_ITEMS) {
        expect(await owns(buyer.mongoId, code)).toBe(true);
      }
      const orders = await setOrders(buyer);
      expect(orders).toHaveLength(1);
      expect(orders[0]).toMatchObject({
        sku: 'event_set:m24_set:BND-001',
        currency: 'RG',
        price: 1530,
        listPrice: 2050,
        status: 'complete',
        deal: null,
      });
      const debits = (await rgRows(buyer)).filter(
        (r) => r.direction === 'DEBIT',
      );
      expect(debits).toHaveLength(1);
      expect(debits[0].amount).toBe(1530);
      // a purchase never credits RC
      expect(await ledger(buyer.mongoId, LedgerAsset.RC)).toHaveLength(0);

      const replay = await post(buyer, '/m24_set/set/buy', {
        idempotencyKey: key,
      });
      expect(replay.status).toBe(200);
      expect((replay.body as LiveEventDetailView).set?.bought).toBe(true);
      const again = await post(buyer, '/m24_set/set/buy', {
        idempotencyKey: 'pc2_m24-buy-0003',
      });
      expect(again.status).toBe(409);
      expect(await setOrders(buyer)).toHaveLength(1);
      expect(
        (await rgRows(buyer)).filter((r) => r.direction === 'DEBIT'),
      ).toHaveLength(1);

      const row = await h.connection.collection('live_event_states').findOne({
        userId: new Types.ObjectId(buyer.mongoId),
        eventId: 'm24_set',
      });
      expect(row?.set).toMatchObject({
        key,
        orderId: String(orders[0]._id),
        via: 'm17',
        rg: 1530,
      });
    } finally {
      linked.mockRestore();
    }
  });

  it('LIV-05 §34: short of RG → M17 refuses, nothing charged or granted', async () => {
    clock = dayAt(2);
    const poor = await h.auth('pc2_m24-poor');
    await signUp(h.connection, poor);
    await fundRg(poor, 100);
    const linked = linkedAs(true);
    try {
      const buy = await post(poor, '/m24_set/set/buy', {
        idempotencyKey: 'pc2_m24-poor-0001',
      });
      expect(buy.status).toBe(400);
      expect(buy.body.code).toBe('insufficient_rg');
      expect(await setOrders(poor)).toHaveLength(0);
      expect(await owns(poor.mongoId, E2E_SET_ITEMS[0])).toBe(false);
      const detail = await get<LiveEventDetailView>(poor, '/m24_set');
      expect(detail.set).toMatchObject({ bought: false, rg_balance: 100 });
    } finally {
      linked.mockRestore();
    }
  });

  it('an unknown event is 404; an ended event is gone from the list', async () => {
    clock = dayAt(2);
    expect((await post(captain, '/nope/calendar/claim')).status).toBe(404);
    clock = new Date('2027-01-21T00:00:00Z');
    const list = await get<LiveEventsListView>(captain, '');
    expect(list.events.map((e) => e.id)).toEqual(['m24_later']);
  });

  it('M26 M7: the server refuses a live_events window across a season reset (409 + boundary)', async () => {
    const ops = await h.auth('pc2_m24-ops');
    const opsId = new Types.ObjectId(ops.mongoId);
    await h.connection
      .collection('users')
      .updateOne({ _id: opsId }, { $set: { role: UserRole.LIVE_OPS } });
    const reason = 'pc2 m24 season boundary e2e';
    const before = await h.connection
      .collection('config_entries')
      .countDocuments({ key: 'live_events' });
    const payload = {
      event_sets_enabled: false,
      events: [
        fixtureEvent({
          id: 'm24_cross',
          template: 'lxp_boost',
          starts_at: '2027-03-29T00:00:00.000Z',
          ends_at: '2027-04-03T00:00:00.000Z',
        }),
      ],
    };
    try {
      const draft = await request(h.server)
        .post('/config/admin/live_events/drafts')
        .set(h.authHeader(ops.accessToken))
        .send({ payload, reason });
      expect(draft.status).toBe(409);
      expect(draft.body).toMatchObject({
        code: 'LIVE_EVENT_SEASON_BOUNDARY',
        event_id: 'm24_cross',
        // Season 3 starts 2027-04-01 00:00 Riyadh (BF19 launch calendar).
        boundary: '2027-03-31T21:00:00.000Z',
      });
      const check = await request(h.server)
        .post('/config/admin/live_events/validate')
        .set(h.authHeader(ops.accessToken))
        .send({ payload });
      expect(check.status).toBe(200);
      expect(check.body.data.valid).toBe(false);
      expect(JSON.stringify(check.body.data.issues)).toContain(
        '2027-03-31T21:00:00.000Z',
      );
      expect(
        await h.connection
          .collection('config_entries')
          .countDocuments({ key: 'live_events' }),
      ).toBe(before);
    } finally {
      await h.connection
        .collection('admin_audit_log')
        .deleteMany({ actorId: opsId })
        .catch(() => undefined);
    }
  });
});
