import { ClockService } from '../../clock/clock.service';
import { RemoteConfigService } from '../../config/config.service';
import {
  STORE_DEFAULTS,
  type StoreConfig,
} from '../../config/keys/store.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '../../config/testing/in-memory-config.repos';
import { earnedDealIssues } from './earned-editions';
import { StoreClock } from './store-clock';
import { StoreContextService } from './store-context.service';

/**
 * BF10 (Kanak M21 #9): the `store` config's deal validation couldn't see the
 * `earned_editions` roster. Saving a Daily Deal / Seasonal Sale pick that is an
 * Earned Edition is now refused (RC only, never discounted: Store Catalog #4,
 * Discount Engine #5).
 */

const AT = new Date('2027-03-25T08:00:00.000Z');
const TODAY = '2027-03-25';
const LISTED = new Set(['TRL-005']);

const override = (day: string, item: string) => ({ day, item, depth_pct: 25 });
const sale = (id: string, starts: string, ends: string, items: string[]) => ({
  id,
  name: 'Test Sale',
  starts_at: starts,
  ends_at: ends,
  items: items.map((item) => ({ item, pct: 30 })),
});
const store = (
  overrides: ReturnType<typeof override>[],
  sales: ReturnType<typeof sale>[] = [],
): StoreConfig => ({
  ...STORE_DEFAULTS,
  daily_deal: { ...STORE_DEFAULTS.daily_deal, overrides },
  sales,
});

describe('BF10 earnedDealIssues', () => {
  it('refuses a Daily Deal override of a listed item, today or later', () => {
    expect(
      earnedDealIssues(
        store([
          override(TODAY, 'TRL-005'),
          override('2027-03-30', 'TRL-005'),
          override(TODAY, 'TRL-006'),
        ]),
        LISTED,
        TODAY,
        AT,
      ),
    ).toEqual([
      {
        path: 'daily_deal.overrides.0.item',
        message: 'TRL-005 is an Earned Edition (RC only, never discounted)',
      },
      {
        path: 'daily_deal.overrides.1.item',
        message: 'TRL-005 is an Earned Edition (RC only, never discounted)',
      },
    ]);
  });

  it('refuses a listed item in a Seasonal Sale that has not ended', () => {
    const issues = earnedDealIssues(
      store(
        [],
        [
          sale(
            'SAL-01',
            '2027-03-24T00:00:00.000Z',
            '2027-03-28T00:00:00.000Z',
            ['RIM-003', 'TRL-005'],
          ),
          sale(
            'SAL-02',
            '2027-04-01T00:00:00.000Z',
            '2027-04-04T00:00:00.000Z',
            ['TRL-005'],
          ),
        ],
      ),
      LISTED,
      TODAY,
      AT,
    );
    expect(issues.map((i) => i.path)).toEqual([
      'sales.0.items.1.item',
      'sales.1.items.0.item',
    ]);
  });

  it('passes history (a past day / an ended sale), other items and an empty roster', () => {
    const cfg = store(
      [override('2027-03-24', 'TRL-005'), override(TODAY, 'RIM-003')],
      [
        sale('SAL-01', '2027-03-20T00:00:00.000Z', '2027-03-23T00:00:00.000Z', [
          'TRL-005',
        ]),
      ],
    );
    expect(earnedDealIssues(cfg, LISTED, TODAY, AT)).toEqual([]);
    expect(
      earnedDealIssues(
        store([override(TODAY, 'TRL-005')]),
        new Set(),
        TODAY,
        AT,
      ),
    ).toEqual([]);
  });
});

describe('BF10 store config guard (cross-key with earned_editions)', () => {
  const setup = async () => {
    const clock = new ClockService();
    const redis = fakeRedis();
    const config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
      clock,
    );
    await config.onModuleInit();
    const ctx = new StoreContextService(
      {} as never,
      config,
      new StoreClock(clock),
    );
    ctx.onModuleInit();
    const list = async (items: { item: string; price_rc: number }[]) => {
      const draft = await config.createDraft('earned_editions', { items });
      await config.activate('earned_editions', draft.version);
    };
    return { config, list };
  };
  const future = '2099-01-07';

  it('refuses saving a Daily Deal / sale pick that is an Earned Edition', async () => {
    const { config, list } = await setup();
    const pick = store(
      [override(future, 'TRL-005')],
      [
        sale('SAL-01', '2099-01-01T00:00:00.000Z', '2099-01-04T00:00:00.000Z', [
          'TRL-005',
        ]),
      ],
    );
    // not listed yet: the store schema alone accepts it
    await expect(config.check('store', pick)).resolves.toBeDefined();

    await list([{ item: 'TRL-005', price_rc: 7500 }]);
    for (const save of [
      () => config.check('store', pick),
      () => config.createDraft('store', pick),
    ]) {
      await expect(save()).rejects.toMatchObject({
        response: {
          code: 'CONFIG_INVALID',
          issues: [
            { path: 'daily_deal.overrides.0.item' },
            { path: 'sales.0.items.0.item' },
          ],
        },
      });
    }
    // other picks still save
    await expect(
      config.createDraft('store', store([override(future, 'RIM-003')])),
    ).resolves.toMatchObject({ key: 'store' });
  });
});
