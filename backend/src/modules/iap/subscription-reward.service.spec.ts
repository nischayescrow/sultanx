import { Types } from 'mongoose';
import {
  SUBSCRIPTIONS_DEFAULTS,
  type SubscriptionsConfig,
} from '../config/keys/subscriptions.schema';
import { InboxMessageType } from '../inbox/types/inbox.types';
import type { SubscriptionRow } from './repositories/subscription.repository';
import type { SubscriptionTerm } from './schemas/subscription.schema';
import {
  SubscriptionRewardService,
  VIP_SOURCE,
} from './subscription-reward.service';

const USER = new Types.ObjectId();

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
  const vipSub = (term: Partial<SubscriptionTerm>) => {
    const s = {
      _id: new Types.ObjectId(),
      userId: USER,
      kind: 'vip',
      terms: [
        {
          orderId: `O${subs.length}`,
          startAt: new Date(),
          endAt: new Date(),
          instantRg: 0,
          dailyRg: 0,
          claims: 0,
          claimed: 0,
          rewards: [],
          ...term,
        },
      ],
    } as unknown as SubscriptionRow;
    subs.push(s);
    return s;
  };
  return { svc, timedCars, inventory, inbox, notif, analytics, repo, vipSub };
}

describe('M19 member rewards (Subscriptions #7, #13, #16)', () => {
  it('month 1 of a season: the member car + full kit once per season, NT-019, car_acquired member_car', async () => {
    const { svc, timedCars, inbox, notif, analytics, vipSub } = setup();
    const s = vipSub({ season: 1, seasonMonth: 1 });
    expect(
      await svc.grantForTerm(s, s.terms[0], SUBSCRIPTIONS_DEFAULTS, new Date()),
    ).toBe(true);
    expect(timedCars.add).toHaveBeenCalledWith(
      String(USER),
      expect.objectContaining({ code: 'CAR-M01' }),
      VIP_SOURCE,
      expect.any(Date),
      [],
      null,
    );
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.MEMBER_CAR,
        vars: { car_name: 'VIP Member Car', kit_count: 6 },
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
    // a second term in the same season: no second car
    const again = vipSub({ season: 1, seasonMonth: 1 });
    await svc.grantForTerm(
      again,
      again.terms[0],
      SUBSCRIPTIONS_DEFAULTS,
      new Date(),
    );
    expect(timedCars.add).toHaveBeenCalledTimes(1);
  });

  it('VIP Name Frame + Title join the collection (source vip)', async () => {
    const { svc, inventory, vipSub } = setup();
    const s = vipSub({ season: 1, seasonMonth: 1 });
    await svc.grantForTerm(s, s.terms[0], SUBSCRIPTIONS_DEFAULTS, new Date());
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

  it('month 2: the accessory when configured; nothing when it is not (Season 1 has none)', async () => {
    const { svc, timedCars, inventory, vipSub } = setup();
    const s = vipSub({ season: 2, seasonMonth: 2 });
    await svc.grantForTerm(s, s.terms[0], SUBSCRIPTIONS_DEFAULTS, new Date());
    expect(timedCars.add).not.toHaveBeenCalled();
    const cfg: SubscriptionsConfig = {
      ...SUBSCRIPTIONS_DEFAULTS,
      member_rewards: [
        { season: 2, car_code: 'CAR-M01', accessory_code: 'RIM-001' },
      ],
    };
    inventory.pushOwnedIfAbsent.mockClear();
    await svc.grantForTerm(s, s.terms[0], cfg, new Date());
    expect(inventory.pushOwnedIfAbsent).toHaveBeenCalledWith(
      String(USER),
      'ownRims',
      expect.objectContaining({ source: VIP_SOURCE }),
      null,
    );
    expect(s.terms[0].rewards).toEqual([
      expect.objectContaining({
        kind: 'accessory',
        code: 'RIM-001',
        season: 2,
      }),
    ]);
  });

  it('a refunded term takes back its car + kit (timed-car removal by source vip)', async () => {
    const { svc, timedCars, repo, vipSub } = setup();
    const s = vipSub({ season: 1, seasonMonth: 1 });
    await svc.grantForTerm(s, s.terms[0], SUBSCRIPTIONS_DEFAULTS, new Date());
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

  it('vaults and refunded terms get nothing', async () => {
    const { svc, timedCars, vipSub } = setup();
    const s = vipSub({ season: 1, seasonMonth: 1, revokedAt: new Date() });
    expect(
      await svc.grantForTerm(s, s.terms[0], SUBSCRIPTIONS_DEFAULTS, new Date()),
    ).toBe(false);
    expect(
      await svc.grantForTerm(
        { ...s, kind: 'royal' } as SubscriptionRow,
        s.terms[0],
        SUBSCRIPTIONS_DEFAULTS,
        new Date(),
      ),
    ).toBe(false);
    expect(timedCars.add).not.toHaveBeenCalled();
  });
});
