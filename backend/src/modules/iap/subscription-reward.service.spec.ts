import { Types } from 'mongoose';
import {
  SUBSCRIPTIONS_DEFAULTS,
  type SubscriptionsConfig,
} from '../config/keys/subscriptions.schema';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import { InboxMessageType } from '../inbox/types/inbox.types';
import type { SubscriptionRow } from './repositories/subscription.repository';
import {
  SubscriptionState,
  type SubscriptionTerm,
} from './schemas/subscription.schema';
import {
  SubscriptionRewardService,
  VIP_SOURCE,
} from './subscription-reward.service';

const USER = new Types.ObjectId();

// Season 1 = Dec 2026 (one month), Season 2 = Jan–Feb 2027 (Feb = month 2).
const NOV_20 = new Date('2026-11-20T12:00:00+03:00');
const DAY1 = new Date('2026-12-01T03:40:00+03:00');
const DEC_20 = new Date('2026-12-20T12:00:00+03:00');
const FEB_3 = new Date('2027-02-03T12:00:00+03:00');
const S1M1 = { season: 1, month: 1 };
const S2M2 = { season: 2, month: 2 };

function setup() {
  const subs: SubscriptionRow[] = [];
  const repo = {
    findByUser: jest.fn(() => Promise.resolve(subs)),
    pushReward: jest.fn(
      (id: string, orderId: string, r: SubscriptionTerm['rewards'][number]) => {
        subs
          .find((s) => String(s._id) === id)!
          .terms.find((t) => t.orderId === orderId)!
          .rewards.push(r);
        return Promise.resolve();
      },
    ),
    markRewardRevoked: jest.fn(() => Promise.resolve()),
  };
  const timedCars = {
    geometry: jest.fn(() => Promise.resolve([])),
    add: jest.fn(() =>
      Promise.resolve({
        rows: [
          { field: 'ownCarSkins', assetId: 801 },
          { field: 'ownRims', assetId: 7011 },
        ],
        madeConfig: true,
      }),
    ),
    afterAdd: jest.fn(() => Promise.resolve()),
    remove: jest.fn(() => Promise.resolve()),
  };
  const inventory = {
    pushOwnedIfAbsent: jest.fn(() => Promise.resolve(true)),
    pullTimedRows: jest.fn(() => Promise.resolve(1)),
    refreshCaches: jest.fn(() => Promise.resolve()),
  };
  const carConfigs = { removeTimedCar: jest.fn(() => Promise.resolve()) };
  const inbox = { write: jest.fn(() => Promise.resolve()) };
  const notif = { push: jest.fn(() => Promise.resolve()) };
  const analytics = { emit: jest.fn() };
  const redis = {
    tryLock: jest.fn(() => Promise.resolve(true)),
    unlock: jest.fn(() => Promise.resolve(true)),
  };
  const svc = new SubscriptionRewardService(
    repo as never,
    timedCars as never,
    inventory as never,
    carConfigs as never,
    inbox as never,
    notif as never,
    analytics as never,
    redis as never,
  );
  /** A VIP row whose paid term ran from 20 Nov (joined before Season 1). */
  const vipSub = (
    term: Partial<SubscriptionTerm>,
    sub: Partial<SubscriptionRow> = {},
  ) => {
    const s = {
      _id: new Types.ObjectId(),
      userId: USER,
      kind: 'vip',
      state: SubscriptionState.ACTIVE,
      expiresAt: DEC_20,
      terms: [
        {
          orderId: `O${subs.length}`,
          startAt: NOV_20,
          endAt: DEC_20,
          instantRg: 0,
          dailyRg: 0,
          claims: 0,
          claimed: 0,
          rewards: [],
          ...term,
        },
      ],
      ...sub,
    } as unknown as SubscriptionRow;
    subs.push(s);
    return s;
  };
  return { svc, timedCars, inventory, inbox, notif, analytics, repo, vipSub };
}

describe('M19 / BF15 member rewards (Subscriptions #7, #13, #16, #17, #19)', () => {
  it("#17: on the season's first day every active VIP gets the car + full kit once; NT-019, car_acquired member_car", async () => {
    const { svc, timedCars, inbox, notif, analytics, repo, vipSub } = setup();
    const s = vipSub({});
    expect(await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1)).toBe(
      true,
    );
    expect(timedCars.add).toHaveBeenCalledWith(
      String(USER),
      expect.objectContaining({ code: 'CAR-M01' }),
      VIP_SOURCE,
      DAY1,
      [],
      null,
    );
    // on the paid term that covers the season's first day (#16: its refund takes it back)
    expect(repo.pushReward).toHaveBeenCalledWith(
      String(s._id),
      'O0',
      expect.objectContaining({ kind: 'car', code: 'CAR-M01', season: 1 }),
    );
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.MEMBER_CAR,
        vars: {
          car_name: 'VIP Member Car',
          kit_count: 6,
          membership: "Sultan's VIP Circle · Season 1", // TC-896, LOB-08k
        },
      }),
    );
    expect(notif.push).toHaveBeenCalledWith(
      expect.objectContaining({ nt: 'NT-019', variant: 'A' }),
    );
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'car_acquired',
        params: expect.objectContaining({ source: 'member_car', kit_items: 6 }),
      }),
    );
    // the job again later in month 1, then a renewal on another row: no second car
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, DEC_20, S1M1);
    const again = vipSub({ startAt: DEC_20, endAt: new Date('2027-01-20') });
    await svc.grantDue(again, SUBSCRIPTIONS_DEFAULTS, DEC_20, S1M1);
    expect(timedCars.add).toHaveBeenCalledTimes(1);
  });

  it('#17: a Captain who joins later in month 1 gets it at purchase; one who joins in month 2 does not', async () => {
    const { svc, timedCars, vipSub } = setup();
    const late = vipSub(
      { startAt: DEC_20, endAt: new Date('2027-01-20') },
      { expiresAt: new Date('2027-01-20') },
    );
    await svc.grantDue(late, SUBSCRIPTIONS_DEFAULTS, DEC_20, S1M1);
    expect(timedCars.add).toHaveBeenCalledTimes(1);
    expect(late.terms[0].rewards).toEqual([
      expect.objectContaining({ kind: 'car', season: 1 }),
    ]);

    const { svc: svc2, timedCars: cars2, vipSub: vipSub2 } = setup();
    const m2 = vipSub2(
      {
        startAt: FEB_3,
        endAt: new Date('2027-03-03'),
        season: 2,
        seasonMonth: 2,
      },
      { expiresAt: new Date('2027-03-03') },
    );
    await svc2.grantDue(m2, SUBSCRIPTIONS_DEFAULTS, FEB_3, S2M2);
    expect(cars2.add).not.toHaveBeenCalled();
  });

  it('#17: a cancelled-but-paid VIP is active on day 1; expired, replaced and refunded rows are not', async () => {
    const { svc, timedCars, vipSub } = setup();
    const expired = vipSub({}, { state: SubscriptionState.EXPIRED });
    await svc.grantDue(expired, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    const replaced = vipSub({}, { replacedByToken: 'newer' });
    await svc.grantDue(replaced, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    const refunded = vipSub({ revokedAt: NOV_20 });
    expect(
      await svc.grantDue(refunded, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1),
    ).toBe(false);
    expect(timedCars.add).not.toHaveBeenCalled();
    const cancelled = vipSub({}, { state: SubscriptionState.CANCELED });
    await svc.grantDue(cancelled, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    expect(timedCars.add).toHaveBeenCalledTimes(1);
  });

  it('#19: in grace the car waits for the payment and comes once it is paid; an unpaid term alone grants nothing', async () => {
    const { svc, timedCars, inventory, vipSub } = setup();
    const graceEnd = new Date('2026-12-08T00:00:00+03:00');
    const s = vipSub(
      { endAt: DAY1 },
      { state: SubscriptionState.GRACE, expiresAt: graceEnd },
    );
    // the renewal the store has not been paid for yet
    s.terms.push({
      orderId: 'O0..1',
      startAt: DAY1,
      endAt: graceEnd,
      instantRg: 0,
      dailyRg: 0,
      claims: 0,
      claimed: 0,
      rewards: [],
      awaitingPayment: true,
    } as SubscriptionTerm);
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    expect(timedCars.add).not.toHaveBeenCalled();

    // the payment goes through on day 4 (still month 1): the renewal covers the day
    const d4 = new Date('2026-12-04T10:00:00+03:00');
    s.state = SubscriptionState.ACTIVE;
    s.expiresAt = new Date('2027-01-01T00:00:00+03:00');
    s.terms[1].awaitingPayment = false;
    s.terms[1].endAt = s.expiresAt;
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, d4, S1M1);
    expect(timedCars.add).toHaveBeenCalledTimes(1);
    expect(s.terms[1].rewards).toEqual([
      expect.objectContaining({ kind: 'car', season: 1 }),
    ]);

    // a first purchase whose payment is still pending: nothing, not even frame / title
    const { svc: svc2, inventory: inv2, vipSub: vipSub2 } = setup();
    const unpaid = vipSub2(
      { awaitingPayment: true },
      { state: SubscriptionState.GRACE },
    );
    expect(
      await svc2.grantDue(unpaid, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1),
    ).toBe(false);
    expect(inv2.pushOwnedIfAbsent).not.toHaveBeenCalled();
    void inventory;
  });

  it('BF15b #17: in grace on day 1, grace ends unpaid (account hold) → no car, also when the job runs again', async () => {
    const { svc, timedCars, vipSub } = setup();
    const graceEnd = new Date('2026-12-08T00:00:00+03:00');
    const s = vipSub(
      { endAt: DAY1 },
      { state: SubscriptionState.GRACE, expiresAt: graceEnd },
    );
    s.terms.push({
      orderId: 'O0..1',
      startAt: DAY1,
      endAt: graceEnd,
      instantRg: 0,
      dailyRg: 0,
      claims: 0,
      claimed: 0,
      rewards: [],
      awaitingPayment: true,
    } as SubscriptionTerm);
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    // grace ends unpaid: the store moves to account hold (= lapse, #15)
    s.state = SubscriptionState.ON_HOLD;
    s.terms[1].paymentFailedAt = graceEnd;
    for (const d of [
      '2026-12-08T03:40:00+03:00',
      '2026-12-20T03:40:00+03:00',
    ]) {
      await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, new Date(d), S1M1);
    }
    expect(timedCars.add).not.toHaveBeenCalled();
    expect(s.terms.flatMap((t) => t.rewards)).toEqual([]);
  });

  it('VIP Name Frame + Title join the collection (source vip)', async () => {
    const { svc, inventory, vipSub } = setup();
    const s = vipSub({});
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, NOV_20, null);
    const ids = inventory.pushOwnedIfAbsent.mock.calls.map(
      (c) => (c as unknown[])[2] as { assetId: number; source: string },
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assetId: 1023, source: VIP_SOURCE }),
        expect.objectContaining({ assetId: 1050, source: VIP_SOURCE }),
      ]),
    );
  });

  it('#7: a paid term that starts in Season 2 month 2 gets Rims (RIM-M01, default config), once; nothing when no accessory is set', async () => {
    const { svc, timedCars, inventory, vipSub } = setup();
    const s = vipSub(
      {
        startAt: FEB_3,
        endAt: new Date('2027-03-03'),
        season: 2,
        seasonMonth: 2,
      },
      { expiresAt: new Date('2027-03-03') },
    );
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, FEB_3, S2M2);
    expect(inventory.pushOwnedIfAbsent).toHaveBeenCalledWith(
      String(USER),
      'ownRims',
      expect.objectContaining({ assetId: 801, source: VIP_SOURCE }),
      null,
    );
    expect(s.terms[0].rewards).toEqual([
      expect.objectContaining({
        kind: 'accessory',
        code: 'RIM-M01',
        season: 2,
      }),
    ]);
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, FEB_3, S2M2);
    expect(s.terms[0].rewards).toHaveLength(1);
    expect(timedCars.add).not.toHaveBeenCalled();

    // a season without an accessory: nothing
    const { svc: svc2, vipSub: vipSub2 } = setup();
    const s2 = vipSub2(
      {
        startAt: FEB_3,
        endAt: new Date('2027-03-03'),
        season: 2,
        seasonMonth: 2,
      },
      { expiresAt: new Date('2027-03-03') },
    );
    const none: SubscriptionsConfig = {
      ...SUBSCRIPTIONS_DEFAULTS,
      member_rewards: [{ season: 2, car_code: null, accessory_code: null }],
    };
    await svc2.grantDue(s2, none, FEB_3, S2M2);
    expect(s2.terms[0].rewards).toEqual([]);
  });

  it('#7: the one-month Season 1 gives no accessory (month 2 never comes), only the car', async () => {
    const { svc, timedCars, vipSub } = setup();
    const s = vipSub({});
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    expect(timedCars.add).toHaveBeenCalledTimes(1);
    expect(s.terms[0].rewards.map((r) => r.kind)).toEqual(['car']);
  });

  it('#7 defaults: the one-month Season 1 gives the car only; Season 2 = CAR-M02, then RIM-M01 starts the rotation in month 2 (#21)', () => {
    expect(SUBSCRIPTIONS_DEFAULTS.member_rewards).toEqual([
      { season: 1, car_code: 'CAR-M01', accessory_code: null },
      { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
    ]);
  });

  it('a refunded term takes back its car + kit (timed-car removal by source vip)', async () => {
    const { svc, timedCars, repo, vipSub } = setup();
    const s = vipSub({});
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, DAY1, S1M1);
    await svc.revokeTerm(s, s.terms[0], new Date());
    expect(timedCars.remove).toHaveBeenCalledWith(
      String(USER),
      expect.objectContaining({ code: 'CAR-M01' }),
      VIP_SOURCE,
      {
        rows: [
          { field: 'ownCarSkins', assetId: 801 },
          { field: 'ownRims', assetId: 7011 },
        ],
        madeConfig: true,
      },
    );
    expect(repo.markRewardRevoked).toHaveBeenCalledWith(
      String(s._id),
      s.terms[0].orderId,
      'CAR-M01',
      expect.any(Date),
    );
  });

  it('vaults get nothing', async () => {
    const { svc, timedCars, vipSub } = setup();
    const s = vipSub({});
    expect(
      await svc.grantDue(
        { ...s, kind: 'royal' } as SubscriptionRow,
        SUBSCRIPTIONS_DEFAULTS,
        DAY1,
        S1M1,
      ),
    ).toBe(false);
    expect(timedCars.add).not.toHaveBeenCalled();
  });
});

describe('BF70 · TC-110: a VIP month the server missed', () => {
  // defaults: Season 1 = January 2027, Season 2 = February + March
  const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
  const at = new Date('2027-05-20T12:00:00+03:00');
  const late = (start: string, end: string) =>
    [
      {
        startAt: new Date(`${start}T12:00:00+03:00`),
        endAt: new Date(`${end}T12:00:00+03:00`),
        lateAt: at,
      },
      {
        state: SubscriptionState.EXPIRED,
        expiresAt: new Date(at.getTime() - 1),
      },
    ] as const;

  it('owes the car of the season whose month 1 it covered, also after the membership ended, once', async () => {
    for (const [start, end, season] of [
      ['2027-01-10', '2027-02-10', [1, 2]],
      ['2026-12-20', '2027-01-20', [1]],
      ['2027-02-20', '2027-03-20', [2]],
      ['2027-03-02', '2027-03-30', []], // month 2 of Season 2 only
    ] as const) {
      const { svc, vipSub, timedCars } = setup();
      const s = vipSub(...late(start, end));
      const cfg = {
        ...SUBSCRIPTIONS_DEFAULTS,
        member_rewards: [1, 2].map((n) => ({
          season: n,
          car_code: `CAR-M0${n}`,
          accessory_code: null,
        })),
      };
      await svc.grantDue(s, cfg, at, null, seasons);
      await svc.grantDue(s, cfg, at, null, seasons);
      expect(s.terms[0].rewards.map((r) => r.season)).toEqual(season);
      expect(timedCars.add).toHaveBeenCalledTimes(season.length);
    }
  });

  it('an ended month that was not missed owes nothing more', async () => {
    const { svc, vipSub, timedCars } = setup();
    const [term, sub] = late('2027-01-10', '2027-02-10');
    const s = vipSub({ ...term, lateAt: undefined }, sub);
    await svc.grantDue(s, SUBSCRIPTIONS_DEFAULTS, at, null, seasons);
    expect(timedCars.add).not.toHaveBeenCalled();
  });
});
